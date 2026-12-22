//! Start with the system. Off until the user turns it on; the operating system keeps the
//! state, so nothing is stored in `settings.json`.

use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

/// Passed by the system at login: start in the tray, without the settings window.
pub const AUTOSTART_FLAG: &str = "--autostart";

#[tauri::command]
pub async fn get_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

/// Returns the state after the change, as the system reports it.
#[tauri::command]
pub async fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if manager.is_enabled().map_err(|e| e.to_string())? != enabled {
        if enabled {
            manager.enable().map_err(|e| e.to_string())?;
        } else {
            manager.disable().map_err(|e| e.to_string())?;
        }
    }
    manager.is_enabled().map_err(|e| e.to_string())
}
