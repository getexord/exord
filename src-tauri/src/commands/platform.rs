use crate::platform::{self, Capabilities, Platform};

/// What the current platform can do (capture, paste, clipboard exclusion, active window).
#[tauri::command]
pub fn get_capabilities() -> Capabilities {
    platform::current().capabilities()
}

/// Opens the desktop's shortcut settings for Exord (Wayland, `GlobalHotkey::Portal`).
#[tauri::command]
pub fn configure_global_shortcut_portal() -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        crate::platform::linux::portal::request_configure()
    }
    #[cfg(not(target_os = "linux"))]
    {
        Err("The shortcut portal is only available on Linux".to_string())
    }
}
