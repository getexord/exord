use crate::keyring::{self, ApiKeyMetadata, KeyStatus};
use zeroize::Zeroizing;

#[tauri::command]
pub async fn set_api_key(
    app: tauri::AppHandle,
    key: String,
    provider_id: Option<String>,
) -> Result<(), String> {
    let target_provider = match provider_id {
        Some(p) if !p.trim().is_empty() => p,
        _ => crate::commands::settings::get_settings(app)
            .await
            .map(|s| s.provider)
            .unwrap_or_else(|_| "openrouter".to_string()),
    };
    tokio::task::spawn_blocking(move || keyring::set_key_for_provider(&target_provider, &key))
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))?
}

#[tauri::command]
pub async fn has_api_key() -> Result<bool, String> {
    tokio::task::spawn_blocking(keyring::has_key)
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))?
}

#[tauri::command]
pub async fn delete_api_key() -> Result<(), String> {
    tokio::task::spawn_blocking(keyring::delete_key)
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))?
}

#[tauri::command]
pub async fn list_api_keys() -> Result<Vec<ApiKeyMetadata>, String> {
    tokio::task::spawn_blocking(keyring::list_keys)
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))?
}

#[tauri::command]
pub async fn add_api_key(
    provider_id: String,
    key: String,
    label: Option<String>,
) -> Result<ApiKeyMetadata, String> {
    crate::provider::client::clear_key_cooldown(&key);
    tokio::task::spawn_blocking(move || keyring::add_key(&provider_id, &key, label))
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))?
}

#[tauri::command]
pub async fn delete_api_key_by_id(id: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || keyring::delete_key_by_id(&id))
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))?
}

async fn validate_key_against_provider(provider_id: &str, secret: &str) -> KeyStatus {
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
    {
        Ok(c) => c,
        Err(_) => return KeyStatus::Untested,
    };

    let base_provider = crate::keyring::base_provider_from_scope(provider_id);
    let base_url = match crate::provider::models::get_provider_base_url(base_provider, "") {
        Ok(u) => u,
        Err(_) => {
            if base_provider == "anthropic" {
                "https://api.anthropic.com/v1".to_string()
            } else {
                return KeyStatus::Active;
            }
        }
    };

    let req = if base_provider == "anthropic" {
        client
            .get("https://api.anthropic.com/v1/models")
            .header("x-api-key", secret.trim())
            .header("anthropic-version", "2023-06-01")
    } else {
        let url = format!("{}/models", base_url.trim_end_matches('/'));
        let auth_header = Zeroizing::new(format!("Bearer {}", secret.trim()));
        client
            .get(&url)
            .header("Authorization", auth_header.as_str())
    };

    match req.send().await {
        Ok(res) => {
            let status = res.status();
            if status.is_success() {
                KeyStatus::Active
            } else if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
                KeyStatus::Invalid
            } else if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
                KeyStatus::RateLimited
            } else {
                KeyStatus::Active
            }
        }
        Err(e) => {
            if let Some(status) = e.status() {
                if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
                    KeyStatus::Invalid
                } else if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
                    KeyStatus::RateLimited
                } else {
                    KeyStatus::Untested
                }
            } else {
                KeyStatus::Untested
            }
        }
    }
}

#[tauri::command]
pub async fn verify_api_key(id: String) -> Result<KeyStatus, String> {
    let id_for_lookup = id.clone();
    let (provider_id, secret) = tokio::task::spawn_blocking(move || {
        let keys = keyring::list_keys()?;
        let item = keys
            .into_iter()
            .find(|k| k.id == id_for_lookup)
            .ok_or_else(|| "Key not found".to_string())?;
        let secret = keyring::get_key_secret(&id_for_lookup)?;
        Ok::<_, String>((item.provider_id, secret))
    })
    .await
    .map_err(|e| format!("Keyring task failed: {e}"))??;

    let status = validate_key_against_provider(&provider_id, &secret).await;
    if status == KeyStatus::Active {
        crate::provider::client::clear_key_cooldown(&secret);
    }
    tokio::task::spawn_blocking(move || keyring::update_key_status(&id, status))
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))??;
    Ok(status)
}

#[tauri::command]
pub async fn verify_all_api_keys() -> Result<Vec<ApiKeyMetadata>, String> {
    let keys = tokio::task::spawn_blocking(keyring::list_keys)
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))??;

    for item in &keys {
        let item_id = item.id.clone();
        if let Ok(Ok(secret)) =
            tokio::task::spawn_blocking(move || keyring::get_key_secret(&item_id)).await
        {
            let status = validate_key_against_provider(&item.provider_id, &secret).await;
            if status == KeyStatus::Active {
                crate::provider::client::clear_key_cooldown(&secret);
            }
            let update_id = item.id.clone();
            let _ =
                tokio::task::spawn_blocking(move || keyring::update_key_status(&update_id, status))
                    .await;
        }
    }

    tokio::task::spawn_blocking(keyring::list_keys)
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))?
}

#[tauri::command]
pub async fn get_license_tier() -> Result<String, String> {
    tokio::task::spawn_blocking(keyring::get_license_tier)
        .await
        .map_err(|e| format!("Keyring task failed: {e}"))
}
