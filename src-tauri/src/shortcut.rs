use crate::platform::Platform as _;
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

pub const DEFAULT_SHORTCUT: &str = "Ctrl+Shift+Space";

/// Validates that the shortcut contains at least one modifier and a valid primary key.
pub fn validate_shortcut_structure(shortcut_str: &str) -> Result<(Vec<String>, String), String> {
    let raw = shortcut_str.trim();
    if raw.is_empty() {
        return Err("Shortcut cannot be empty.".to_string());
    }

    let parts: Vec<&str> = raw
        .split('+')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();

    if parts.is_empty() {
        return Err("Shortcut cannot be empty.".to_string());
    }

    let mut modifiers: Vec<String> = Vec::new();
    let mut trigger_key: Option<String> = None;

    for part in parts {
        let lower = part.to_ascii_lowercase();
        match lower.as_str() {
            "ctrl" | "control" | "cmdorctrl" | "commandorcontrol" => {
                if !modifiers.iter().any(|m| m == "Ctrl") {
                    modifiers.push("Ctrl".to_string());
                }
            }
            "alt" | "option" => {
                if !modifiers.iter().any(|m| m == "Alt") {
                    modifiers.push("Alt".to_string());
                }
            }
            "shift" => {
                if !modifiers.iter().any(|m| m == "Shift") {
                    modifiers.push("Shift".to_string());
                }
            }
            "super" | "win" | "windows" | "cmd" | "command" | "meta" => {
                if !modifiers.iter().any(|m| m == "Super") {
                    modifiers.push("Super".to_string());
                }
            }
            _ => {
                if let Some(ref existing) = trigger_key {
                    return Err(format!(
                        "Multiple trigger keys detected: '{}' and '{}'. Shortcut must have exactly one trigger key.",
                        existing,
                        part
                    ));
                }

                // Format trigger key cleanly
                let formatted = format_trigger_key(part);
                trigger_key = Some(formatted);
            }
        }
    }

    if modifiers.is_empty() {
        return Err("Shortcut must include at least one modifier key (Ctrl, Alt, Shift, or Win).".to_string());
    }

    let trigger = trigger_key.ok_or_else(|| {
        "Shortcut must include a trigger key (e.g. Space, A-Z, 0-9, F1-F12).".to_string()
    })?;

    Ok((modifiers, trigger))
}

fn format_trigger_key(raw: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    match lower.as_str() {
        "space" | "spacebar" => "Space".to_string(),
        "enter" | "return" => "Enter".to_string(),
        "tab" => "Tab".to_string(),
        "backspace" => "Backspace".to_string(),
        "escape" | "esc" => "Escape".to_string(),
        "delete" | "del" => "Delete".to_string(),
        "insert" | "ins" => "Insert".to_string(),
        "home" => "Home".to_string(),
        "end" => "End".to_string(),
        "pageup" | "pgup" => "PageUp".to_string(),
        "pagedown" | "pgdown" | "pgdn" => "PageDown".to_string(),
        "arrowup" | "up" => "ArrowUp".to_string(),
        "arrowdown" | "down" => "ArrowDown".to_string(),
        "arrowleft" | "left" => "ArrowLeft".to_string(),
        "arrowright" | "right" => "ArrowRight".to_string(),
        s if s.starts_with('f') && s[1..].chars().all(|c| c.is_ascii_digit()) => {
            s.to_ascii_uppercase()
        }
        s if s.len() == 1 => s.to_ascii_uppercase(),
        _ => {
            // Capitalize first character, lowercase remainder
            let mut c = raw.chars();
            match c.next() {
                None => String::new(),
                Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
            }
        }
    }
}

/// Normalizes a shortcut string into standard Exord format: "Ctrl+Alt+P" or "Ctrl+Shift+Space".
pub fn normalize_shortcut(shortcut_str: &str) -> Result<String, String> {
    let (modifiers, trigger) = validate_shortcut_structure(shortcut_str)?;
    // Sort modifiers deterministically: Ctrl, Alt, Shift, Super
    let mut sorted_modifiers = Vec::new();
    for expected in &["Ctrl", "Alt", "Shift", "Super"] {
        if modifiers.iter().any(|m| m == expected) {
            sorted_modifiers.push(*expected);
        }
    }

    let mut combined = sorted_modifiers.join("+");
    if !combined.is_empty() {
        combined.push('+');
    }
    combined.push_str(&trigger);
    Ok(combined)
}

/// Parse and validate shortcut for Tauri's global shortcut plugin.
pub fn parse_tauri_shortcut(shortcut_str: &str) -> Result<Shortcut, String> {
    let normalized = normalize_shortcut(shortcut_str)?;
    normalized
        .parse::<Shortcut>()
        .map_err(|e| format!("Invalid key combination '{normalized}': {e}"))
}

/// Re-registers the global shortcut in Tauri, unregistering any previous ones.
/// Validates strictly and returns an explicit error on invalid format or OS conflict.
pub fn register_custom_shortcut(app: &AppHandle, shortcut_str: &str) -> Result<String, String> {
    let normalized = normalize_shortcut(shortcut_str)?;

    // Without a native shortcut API (Wayland portal, CLI-only) the key is bound by the
    // desktop environment; there is nothing to register here.
    if crate::platform::current().capabilities().global_hotkey != crate::platform::GlobalHotkey::Native {
        return Ok(normalized);
    }

    let shortcut = normalized
        .parse::<Shortcut>()
        .map_err(|e| format!("Failed to parse shortcut '{normalized}': {e}"))?;

    let _ = app.global_shortcut().unregister_all();

    app.global_shortcut()
        .register(shortcut)
        .map_err(|e| {
            format!("The shortcut '{normalized}' could not be registered with the OS: {e}. It may already be in use by another application.")
        })?;

    Ok(normalized)
}

/// Unregisters all global shortcuts cleanly (used on shutdown).
pub fn unregister_all_shortcuts(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_valid_shortcuts_normalization() {
        assert_eq!(
            normalize_shortcut("ctrl + shift + space").unwrap(),
            "Ctrl+Shift+Space"
        );
        assert_eq!(
            normalize_shortcut("alt+ctrl+p").unwrap(),
            "Ctrl+Alt+P"
        );
        assert_eq!(
            normalize_shortcut("shift+super+f12").unwrap(),
            "Shift+Super+F12"
        );
        assert_eq!(
            normalize_shortcut("ctrl+alt+shift+1").unwrap(),
            "Ctrl+Alt+Shift+1"
        );
    }

    #[test]
    fn test_no_modifier_rejected() {
        assert!(normalize_shortcut("Space").is_err());
        assert!(normalize_shortcut("A").is_err());
        assert!(normalize_shortcut("F5").is_err());
    }

    #[test]
    fn test_only_modifiers_rejected() {
        assert!(normalize_shortcut("Ctrl").is_err());
        assert!(normalize_shortcut("Ctrl+Shift").is_err());
        assert!(normalize_shortcut("Alt+Shift").is_err());
    }

    #[test]
    fn test_empty_rejected() {
        assert!(normalize_shortcut("").is_err());
        assert!(normalize_shortcut("   ").is_err());
    }

    #[test]
    fn test_multiple_triggers_rejected() {
        assert!(normalize_shortcut("Ctrl+A+B").is_err());
        assert!(normalize_shortcut("Ctrl+Space+Enter").is_err());
    }

    #[test]
    fn test_parse_tauri_shortcut() {
        assert!(parse_tauri_shortcut("Ctrl+Shift+Space").is_ok());
        assert!(parse_tauri_shortcut("Ctrl+Alt+P").is_ok());
        assert!(parse_tauri_shortcut("Alt+Shift+A").is_ok());
        assert!(parse_tauri_shortcut("Ctrl+ArrowUp").is_ok());
        assert!(parse_tauri_shortcut("Ctrl+ArrowDown").is_ok());
        assert!(parse_tauri_shortcut("Ctrl+↑").is_err());
    }
}
