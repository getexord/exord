//! Platform-independent helpers for display sessions, global hotkeys and GPU
//! workarounds. They are pure (the environment is passed in) so they are tested on
//! every OS, even though only Linux uses them at runtime.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionType {
    Wayland,
    X11,
    /// Windows, macOS or an unknown Linux session.
    Other,
}

/// How the global shortcut reaches the app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GlobalHotkey {
    /// Registered with the OS by `tauri-plugin-global-shortcut` (Windows, X11 best-effort).
    Native,
    /// `org.freedesktop.portal.GlobalShortcuts`; the user binds the key in system settings.
    Portal,
    /// No usable shortcut API: the user binds `exord --trigger` in the desktop environment.
    CliOnly,
}

/// Decides the session type from `XDG_SESSION_TYPE`, `WAYLAND_DISPLAY` and `DISPLAY`.
pub fn detect_session(
    xdg_session_type: Option<&str>,
    wayland_display: Option<&str>,
    display: Option<&str>,
) -> SessionType {
    fn non_empty(v: Option<&str>) -> Option<&str> {
        v.map(str::trim).filter(|s| !s.is_empty())
    }
    match non_empty(xdg_session_type).map(str::to_ascii_lowercase).as_deref() {
        Some("wayland") => return SessionType::Wayland,
        Some("x11") => return SessionType::X11,
        _ => {}
    }
    if non_empty(wayland_display).is_some() {
        SessionType::Wayland
    } else if non_empty(display).is_some() {
        SessionType::X11
    } else {
        SessionType::Other
    }
}

/// Converts a normalized Exord shortcut (`Ctrl+Shift+Space`) into the trigger format of
/// the XDG shortcuts specification (`CTRL+SHIFT+space`) used as a portal preference.
pub fn to_portal_trigger(shortcut: &str) -> Result<String, String> {
    let normalized = crate::shortcut::normalize_shortcut(shortcut)?;
    let (modifiers, key) = crate::shortcut::validate_shortcut_structure(&normalized)?;
    let mut parts: Vec<String> = modifiers
        .iter()
        .map(|m| match m.as_str() {
            "Ctrl" => "CTRL".to_string(),
            "Alt" => "ALT".to_string(),
            "Shift" => "SHIFT".to_string(),
            _ => "LOGO".to_string(),
        })
        .collect();
    let key = match key.as_str() {
        "Space" => "space".to_string(),
        "Enter" => "Return".to_string(),
        "ArrowUp" => "Up".to_string(),
        "ArrowDown" => "Down".to_string(),
        "ArrowLeft" => "Left".to_string(),
        "ArrowRight" => "Right".to_string(),
        k if k.chars().count() == 1 => k.to_ascii_lowercase(),
        other => other.to_string(),
    };
    parts.push(key);
    Ok(parts.join("+"))
}

/// Environment variables that work around WebKitGTK crashes and blank windows with the
/// proprietary NVIDIA driver. Returns only the variables the user has not set already.
pub fn gpu_workarounds(
    nvidia_driver: bool,
    is_set: &dyn Fn(&str) -> bool,
) -> Vec<(&'static str, &'static str)> {
    if !nvidia_driver {
        return Vec::new();
    }
    [
        ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"),
        ("__NV_DISABLE_EXPLICIT_SYNC", "1"),
    ]
    .into_iter()
    .filter(|(name, _)| !is_set(name))
    .collect()
}

/// Call first thing in `main`, before any window or thread exists. Does nothing outside
/// Linux and nothing on Linux unless the NVIDIA driver is loaded.
pub fn apply_gpu_workarounds() {
    #[cfg(target_os = "linux")]
    {
        let nvidia = std::path::Path::new("/proc/driver/nvidia/version").exists();
        let is_set = |name: &str| std::env::var_os(name).is_some();
        for (name, value) in gpu_workarounds(nvidia, &is_set) {
            std::env::set_var(name, value);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_prefers_xdg_session_type() {
        assert_eq!(detect_session(Some("wayland"), None, Some(":0")), SessionType::Wayland);
        assert_eq!(detect_session(Some("X11"), Some("wayland-0"), None), SessionType::X11);
    }

    #[test]
    fn session_falls_back_to_display_variables() {
        assert_eq!(detect_session(Some("tty"), Some("wayland-0"), Some(":0")), SessionType::Wayland);
        assert_eq!(detect_session(None, None, Some(":0")), SessionType::X11);
        assert_eq!(detect_session(None, Some("  "), Some(":0")), SessionType::X11);
        assert_eq!(detect_session(None, None, None), SessionType::Other);
        assert_eq!(detect_session(Some(""), Some(""), Some("")), SessionType::Other);
    }

    #[test]
    fn portal_trigger_follows_the_xdg_format() {
        assert_eq!(to_portal_trigger("Ctrl+Shift+Space").unwrap(), "CTRL+SHIFT+space");
        assert_eq!(to_portal_trigger("alt+ctrl+p").unwrap(), "CTRL+ALT+p");
        assert_eq!(to_portal_trigger("Super+F5").unwrap(), "LOGO+F5");
        assert_eq!(to_portal_trigger("Ctrl+Enter").unwrap(), "CTRL+Return");
        assert_eq!(to_portal_trigger("Ctrl+Up").unwrap(), "CTRL+Up");
        assert!(to_portal_trigger("Space").is_err());
        assert!(to_portal_trigger("").is_err());
    }

    #[test]
    fn gpu_workarounds_only_apply_for_nvidia() {
        assert!(gpu_workarounds(false, &|_| false).is_empty());
        let vars = gpu_workarounds(true, &|_| false);
        assert_eq!(
            vars,
            vec![
                ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"),
                ("__NV_DISABLE_EXPLICIT_SYNC", "1")
            ]
        );
    }

    #[test]
    fn gpu_workarounds_respect_user_overrides() {
        let vars = gpu_workarounds(true, &|name| name == "WEBKIT_DISABLE_DMABUF_RENDERER");
        assert_eq!(vars, vec![("__NV_DISABLE_EXPLICIT_SYNC", "1")]);
        assert!(gpu_workarounds(true, &|_| true).is_empty());
    }
}
