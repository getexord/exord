use crate::platform::{self, Capabilities, Platform};

/// What the current platform can do (capture, paste, clipboard exclusion, active window).
#[tauri::command]
pub fn get_capabilities() -> Capabilities {
    platform::current().capabilities()
}
