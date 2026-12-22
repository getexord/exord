use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;
use tauri::{AppHandle, Manager};

static SETTINGS_SAVE_MUTEX: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppSettings {
    pub provider: String,
    pub custom_url: String,
    pub model_id: String,
    pub fallback_model_id: Option<String>,
    pub theme: String,
    pub language: String,
    #[serde(default)]
    pub always_output_english: bool,
    #[serde(default)]
    pub hide_mascot: bool,
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    #[serde(default)]
    pub glass_surfaces: bool,
    /// When true, text pasted back from the popup keeps redaction placeholders
    /// (e.g. `[API_KEY_1]`) instead of the original values.
    #[serde(default)]
    pub keep_placeholders_on_paste: bool,
    /// When true, the shortcut improves the selected text at once, without a click.
    #[serde(default)]
    pub sharpen_on_trigger: bool,
    /// The project the user picked last in the popup. Written by the backend only
    /// (`set_last_project_id`); `save_settings` keeps the stored value.
    #[serde(default)]
    pub last_project_id: Option<String>,
}

pub fn default_shortcut() -> String {
    crate::shortcut::DEFAULT_SHORTCUT.to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            provider: "openrouter".to_string(),
            custom_url: "https://openrouter.ai/api/v1".to_string(),
            model_id: "anthropic/claude-sonnet-5.5".to_string(),
            fallback_model_id: None,
            theme: "system".to_string(),
            language: "en".to_string(),
            always_output_english: false,
            hide_mascot: false,
            shortcut: default_shortcut(),
            glass_surfaces: false,
            keep_placeholders_on_paste: false,
            sharpen_on_trigger: false,
            last_project_id: None,
        }
    }
}

fn get_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve config directory: {e}"))?;
    if !config_dir.exists() {
        fs::create_dir_all(&config_dir)
            .map_err(|e| format!("Failed to create config directory: {e}"))?;
    }
    Ok(config_dir.join("settings.json"))
}

pub fn load_settings_sync(app: &AppHandle) -> Result<AppSettings, String> {
    let path = get_settings_path(app)?;
    if !path.exists() {
        let defaults = AppSettings::default();
        let serialized = serde_json::to_string_pretty(&defaults)
            .map_err(|e| format!("Failed to serialize default settings: {e}"))?;
        crate::storage::atomic_write_string(&path, &serialized)?;
        return Ok(defaults);
    }

    let (mut settings, recovered) = crate::storage::load_json_or_recover::<AppSettings>(&path)?;
    if recovered {
        if let Some(warn_state) = app.try_state::<crate::storage::RecoveryWarnings>() {
            warn_state.push("settings.json");
        }
    }

    if settings.model_id.trim().is_empty() {
        settings.model_id = AppSettings::default().model_id;
    }
    if settings.shortcut.trim().is_empty() {
        settings.shortcut = default_shortcut();
    }
    Ok(settings)
}

pub fn save_settings_sync(app: &AppHandle, mut settings: AppSettings) -> Result<(), String> {
    if settings.model_id.trim().is_empty() {
        settings.model_id = AppSettings::default().model_id;
    }
    if settings.shortcut.trim().is_empty() {
        settings.shortcut = default_shortcut();
    }

    let normalized = crate::shortcut::register_custom_shortcut(app, &settings.shortcut)?;
    settings.shortcut = normalized;

    let path = get_settings_path(app)?;
    let serialized = serde_json::to_string_pretty(&settings)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    crate::storage::atomic_write_string(&path, &serialized)?;
    Ok(())
}

#[tauri::command]
pub async fn get_settings(app: AppHandle) -> Result<AppSettings, String> {
    tokio::task::spawn_blocking(move || load_settings_sync(&app))
        .await
        .map_err(|e| format!("Failed to load settings task: {e}"))?
}

/// Remembers the project the user chose last. Does not touch the shortcut registration.
pub async fn set_last_project_id(app: AppHandle, project_id: Option<String>) -> Result<(), String> {
    let _save_guard = SETTINGS_SAVE_MUTEX
        .get_or_init(|| tokio::sync::Mutex::new(()))
        .lock()
        .await;
    tokio::task::spawn_blocking(move || {
        let mut settings = load_settings_sync(&app)?;
        if settings.last_project_id == project_id {
            return Ok(());
        }
        settings.last_project_id = project_id;
        let path = get_settings_path(&app)?;
        let serialized = serde_json::to_string_pretty(&settings)
            .map_err(|e| format!("Failed to serialize settings: {e}"))?;
        crate::storage::atomic_write_string(&path, &serialized)
    })
    .await
    .map_err(|e| format!("Failed to save settings task: {e}"))?
}

#[tauri::command]
pub async fn update_global_shortcut(app: AppHandle, shortcut: String) -> Result<String, String> {
    crate::shortcut::register_custom_shortcut(&app, &shortcut)
}

#[tauri::command]
pub async fn save_settings(app: AppHandle, mut settings: AppSettings) -> Result<(), String> {
    let _save_guard = SETTINGS_SAVE_MUTEX
        .get_or_init(|| tokio::sync::Mutex::new(()))
        .lock()
        .await;

    if settings.model_id.trim().is_empty() {
        settings.model_id = AppSettings::default().model_id;
    }
    if settings.shortcut.trim().is_empty() {
        settings.shortcut = default_shortcut();
    }

    let app_for_load = app.clone();
    let previous = tokio::task::spawn_blocking(move || load_settings_sync(&app_for_load))
        .await
        .ok()
        .and_then(|res| res.ok());
    let previous_shortcut = previous
        .as_ref()
        .map(|s| s.shortcut.clone())
        .unwrap_or_else(default_shortcut);
    // The webview holds a copy of the settings; never let it overwrite this field.
    settings.last_project_id = previous.and_then(|s| s.last_project_id);

    // Register global shortcut; if registration fails, restore previous working shortcut and return error.
    let normalized = match crate::shortcut::register_custom_shortcut(&app, &settings.shortcut) {
        Ok(norm) => norm,
        Err(err) => {
            if previous_shortcut != settings.shortcut {
                let _ = crate::shortcut::register_custom_shortcut(&app, &previous_shortcut);
            }
            return Err(err);
        }
    };
    settings.shortcut = normalized;
    crate::tray::apply_language(&app, &settings);

    let path = get_settings_path(&app)?;
    tokio::task::spawn_blocking(move || {
        let serialized = serde_json::to_string_pretty(&settings)
            .map_err(|e| format!("Failed to serialize settings: {e}"))?;
        crate::storage::atomic_write_string(&path, &serialized)
    })
    .await
    .map_err(|e| format!("Failed to save settings task: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_settings_serialization_roundtrip() {
        let original = AppSettings {
            provider: "custom".to_string(),
            custom_url: "http://localhost:8080/v1".to_string(),
            model_id: "test-model".to_string(),
            fallback_model_id: Some("fallback-model".to_string()),
            theme: "dark".to_string(),
            language: "pl".to_string(),
            always_output_english: true,
            hide_mascot: true,
            shortcut: "Ctrl+Alt+P".to_string(),
            glass_surfaces: false,
            keep_placeholders_on_paste: true,
            sharpen_on_trigger: true,
            last_project_id: Some("proj-1".to_string()),
        };

        let json = serde_json::to_string(&original).expect("Serialization failed");
        
        // Assert that the serialized JSON never contains an API key field
        assert!(!json.to_lowercase().contains("key"));
        assert!(!json.to_lowercase().contains("token"));
        assert!(!json.to_lowercase().contains("secret"));

        let deserialized: AppSettings = serde_json::from_str(&json).expect("Deserialization failed");
        assert_eq!(original, deserialized);
    }

    #[test]
    fn test_settings_defaults() {
        let defaults = AppSettings::default();
        assert_eq!(defaults.provider, "openrouter");
        assert_eq!(defaults.custom_url, "https://openrouter.ai/api/v1");
        assert_eq!(defaults.model_id, "anthropic/claude-sonnet-5.5");
        assert_eq!(defaults.fallback_model_id, None);
        assert_eq!(defaults.theme, "system");
        assert_eq!(defaults.language, "en");
        assert_eq!(defaults.always_output_english, false);
        assert_eq!(defaults.hide_mascot, false);
        assert_eq!(defaults.shortcut, "Ctrl+Shift+Space");
        assert_eq!(defaults.glass_surfaces, false);
        assert_eq!(defaults.keep_placeholders_on_paste, false);
    }

    #[test]
    fn test_settings_source_of_truth_from_json() {
        let json_from_disk = r#"{
            "provider": "openrouter",
            "custom_url": "https://openrouter.ai/api/v1",
            "model_id": "anthropic/claude-sonnet-5.5",
            "fallback_model_id": null,
            "theme": "dark",
            "language": "pl"
        }"#;

        let loaded: AppSettings = serde_json::from_str(json_from_disk).expect("Deserialization failed");
        assert_eq!(loaded.model_id, "anthropic/claude-sonnet-5.5");
        assert_eq!(loaded.fallback_model_id, None);
        assert_eq!(loaded.theme, "dark");
        assert_eq!(loaded.language, "pl");
        assert_eq!(loaded.always_output_english, false);
        assert_eq!(loaded.hide_mascot, false);
        assert_eq!(loaded.shortcut, "Ctrl+Shift+Space");
        // Missing glass_surfaces in older settings files defaults to disabled.
        assert_eq!(loaded.glass_surfaces, false);
        // Missing keep_placeholders_on_paste (v0.1.0 settings.json) defaults to disabled.
        assert_eq!(loaded.keep_placeholders_on_paste, false);
    }

    #[test]
    fn test_settings_keep_placeholders_on_paste_roundtrip() {
        let json = r#"{
            "provider": "openrouter",
            "custom_url": "https://openrouter.ai/api/v1",
            "model_id": "anthropic/claude-sonnet-5.5",
            "fallback_model_id": null,
            "theme": "light",
            "language": "en",
            "keep_placeholders_on_paste": true
        }"#;
        let loaded: AppSettings = serde_json::from_str(json).expect("Deserialization failed");
        assert!(loaded.keep_placeholders_on_paste);
        let reserialized = serde_json::to_string(&loaded).expect("Serialization failed");
        assert!(reserialized.contains("\"keep_placeholders_on_paste\":true"));
    }

    #[test]
    fn test_empty_model_id_falls_back_to_default() {
        let json_with_empty_model = r#"{
            "provider": "openrouter",
            "custom_url": "https://openrouter.ai/api/v1",
            "model_id": "",
            "fallback_model_id": null,
            "theme": "dark",
            "language": "en"
        }"#;

        let mut loaded: AppSettings = serde_json::from_str(json_with_empty_model).expect("Deserialization failed");
        if loaded.model_id.trim().is_empty() {
            loaded.model_id = AppSettings::default().model_id;
        }
        assert_eq!(loaded.model_id, "anthropic/claude-sonnet-5.5");
    }
}
