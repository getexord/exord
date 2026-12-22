//! Tray menu labels, in the language of the interface.
//!
//! The strings live in the same locale files as the rest of the UI (`src/locales`).

use crate::commands::settings::AppSettings;
use serde_json::Value;
use std::sync::OnceLock;
use tauri::menu::MenuItem;
use tauri::{AppHandle, Manager, Wry};

static EN: OnceLock<Value> = OnceLock::new();
static PL: OnceLock<Value> = OnceLock::new();

fn locale(language: &str) -> &'static Value {
    let (cell, source) = if language == "pl" {
        (&PL, include_str!("../../src/locales/pl.json"))
    } else {
        (&EN, include_str!("../../src/locales/en.json"))
    };
    cell.get_or_init(|| serde_json::from_str(source).unwrap_or(Value::Null))
}

/// Text of `tray.<key>`; the key itself if the locale file does not have it.
pub fn label(language: &str, key: &str) -> String {
    locale(language)["tray"][key].as_str().unwrap_or(key).to_string()
}

/// Menu items whose text follows the language setting.
pub struct TrayItems {
    pub settings: MenuItem<Wry>,
    pub quit: MenuItem<Wry>,
}

pub fn apply_language(app: &AppHandle, settings: &AppSettings) {
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.settings.set_text(label(&settings.language, "settings"));
        let _ = items.quit.set_text(label(&settings.language, "quit"));
    }
}

#[cfg(test)]
mod tests {
    use super::label;

    #[test]
    fn test_labels_exist_in_both_languages() {
        for language in ["en", "pl"] {
            for key in ["settings", "quit"] {
                let text = label(language, key);
                assert!(!text.is_empty() && text != key, "{language}: tray.{key}");
            }
        }
        assert_ne!(label("en", "settings"), label("pl", "settings"));
    }
}
