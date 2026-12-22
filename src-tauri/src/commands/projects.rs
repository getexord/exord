use crate::commands::provider::{
    get_providers, is_local_endpoint, resolve_provider_pool_keys_scoped,
};
use crate::commands::settings::get_settings;
use crate::project::prompt::{audit_or_refresh_start_prompt, START_PROMPT_SYSTEM_INSTRUCTION};
use crate::project::scanner::{redact_secrets, scan_project_dir, ProjectScanPreview};
use crate::project::store::{self, RegisteredProject};
use crate::provider::client::{shared_http_client, PoolKey, ProviderClient, ProviderConfig};
use crate::provider::types::ChatMessage;
use std::path::Path;
use std::time::Duration;
use tauri::AppHandle;

#[tauri::command]
pub async fn scan_project(path: String) -> Result<ProjectScanPreview, String> {
    tokio::task::spawn_blocking(move || {
        let p = Path::new(&path);
        scan_project_dir(p)
    })
    .await
    .map_err(|e| format!("Project scan task failed: {e}"))?
}

#[tauri::command]
pub async fn generate_start_prompt(
    app: AppHandle,
    payload: String,
    provider_id: Option<String>,
    model_id: Option<String>,
    existing_prompt: Option<String>,
) -> Result<String, String> {
    let settings = get_settings(app.clone()).await?;
    let profiles = get_providers(app).await.unwrap_or_default();

    let target_provider = provider_id.unwrap_or(settings.provider);
    let target_model = model_id.unwrap_or(settings.model_id);
    let active_custom_profile = profiles.iter().find(|p| {
        p.is_active && p.provider_id.eq_ignore_ascii_case(&target_provider)
    });
    let target_profile_id = active_custom_profile.map(|p| p.id.clone());
    let target_key_id = active_custom_profile.and_then(|p| p.key_id.clone());
    let custom_count = profiles
        .iter()
        .filter(|p| p.provider_id.eq_ignore_ascii_case("custom"))
        .count();

    let base_url = match crate::provider::models::get_provider_base_url(
        &target_provider,
        &settings.custom_url,
    ) {
        Ok(url) => url,
        Err(e) => return Err(e.to_string()),
    };

    let provider_for_keys = target_provider.clone();
    let mut keys = tokio::task::spawn_blocking(move || {
        resolve_provider_pool_keys_scoped(
            &provider_for_keys,
            target_profile_id.as_deref(),
            target_key_id.as_deref(),
            custom_count <= 1,
        )
    })
    .await
    .map_err(|e| format!("Keyring task failed: {e}"))??;
    if keys.is_empty() {
        if is_local_endpoint(&target_provider, &base_url) {
            keys.push(PoolKey::from("local"));
        } else {
            return Err("No API key configured for provider".to_string());
        }
    }

    let (sanitized_payload, _) = redact_secrets(&payload);

    let messages = vec![
        ChatMessage {
            role: "system".to_string(),
            content: START_PROMPT_SYSTEM_INSTRUCTION.to_string(),
        },
        ChatMessage {
            role: "user".to_string(),
            content: format!("Here is the scanned project context:\n\n{sanitized_payload}"),
        },
    ];

    let config = ProviderConfig {
        base_url,
        primary_model: target_model,
        fallback_model: settings.fallback_model_id,
        timeout: Duration::from_secs(60),
    };

    let http_client = shared_http_client().map_err(|e| e.to_string())?;
    let client = ProviderClient::with_http_client(config, http_client);

    let generated = client
        .complete_text_with_managed_pool(messages, &keys)
        .await
        .map_err(|e| e.to_string())?;

    if let Some(existing) = existing_prompt {
        Ok(audit_or_refresh_start_prompt(&existing, &generated))
    } else {
        Ok(generated)
    }
}

#[tauri::command]
pub async fn get_projects(app: AppHandle) -> Result<Vec<RegisteredProject>, String> {
    tokio::task::spawn_blocking(move || store::list_projects(&app))
        .await
        .map_err(|e| format!("Projects task failed: {e}"))?
}

#[tauri::command]
pub async fn save_project(app: AppHandle, project: RegisteredProject) -> Result<(), String> {
    tokio::task::spawn_blocking(move || store::save_project(&app, project))
        .await
        .map_err(|e| format!("Projects task failed: {e}"))?
}

#[tauri::command]
pub async fn delete_project(app: AppHandle, id: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || store::delete_project(&app, &id))
        .await
        .map_err(|e| format!("Projects task failed: {e}"))?
}

#[tauri::command]
pub async fn pick_project_folder(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = tx.send(folder.map(|f| f.to_string()));
    });
    rx.await.map_err(|e| e.to_string())
}
