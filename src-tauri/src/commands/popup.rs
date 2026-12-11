use crate::project::store::{self, RegisteredProject};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
#[cfg(not(windows))]
use tauri_plugin_clipboard_manager::ClipboardExt;

#[derive(Default)]
pub struct PopupState {
    pub captured_prompt: Mutex<Option<String>>,
    pub target_hwnd: Mutex<Option<isize>>,
    pub target_process: Mutex<Option<String>>,
    pub selected_project_id: Mutex<Option<String>>,
    pub capture_timestamp: Mutex<u64>,
    pub capture_in_flight: AtomicBool,
    pub is_sharpening: AtomicBool,
    pub active_run_id: AtomicU64,
    pub active_sharpen_cancel: Mutex<Option<tokio::sync::watch::Sender<bool>>>,
}

#[tauri::command]
pub async fn cancel_sharpen(state: State<'_, PopupState>) -> Result<(), String> {
    if let Ok(mut lock) = state.active_sharpen_cancel.lock() {
        if let Some(tx) = lock.take() {
            let _ = tx.send(true);
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ApplySharpenedResult {
    pub pasted: bool,
    pub copied_to_clipboard: bool,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PopupContextInfo {
    pub captured_prompt: Option<String>,
    pub selected_project_id: Option<String>,
    pub available_projects: Vec<RegisteredProject>,
    pub target_process: Option<String>,
    pub auto_sharpen: bool,
    #[serde(default)]
    pub timestamp: u64,
}

#[tauri::command]
pub async fn get_captured_prompt(state: State<'_, PopupState>) -> Result<Option<String>, String> {
    let lock = state.captured_prompt.lock().map_err(|e| e.to_string())?;
    Ok(lock.clone())
}

#[tauri::command]
pub async fn get_popup_context(
    app: AppHandle,
    state: State<'_, PopupState>,
) -> Result<PopupContextInfo, String> {
    let captured_prompt = state
        .captured_prompt
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let target_process = state
        .target_process
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let mut selected_project_id = state
        .selected_project_id
        .lock()
        .map_err(|e| e.to_string())?
        .clone();

    let app_for_projects = app.clone();
    let available_projects =
        tokio::task::spawn_blocking(move || store::list_projects(&app_for_projects))
            .await
            .map_err(|e| e.to_string())??;

    if let Some(ref sel_id) = selected_project_id {
        if sel_id != "none" && !available_projects.iter().any(|p| &p.id == sel_id) {
            selected_project_id = None;
            if let Ok(mut lock) = state.selected_project_id.lock() {
                *lock = None;
            }
        }
    }

    let timestamp = state
        .capture_timestamp
        .lock()
        .map(|ts| *ts)
        .unwrap_or(0);

    Ok(PopupContextInfo {
        captured_prompt,
        selected_project_id,
        available_projects,
        target_process,
        auto_sharpen: false,
        timestamp,
    })
}

#[tauri::command]
pub async fn get_popup_capture_state(
    app: AppHandle,
    state: State<'_, PopupState>,
) -> Result<PopupContextInfo, String> {
    get_popup_context(app, state).await
}

#[tauri::command]
pub async fn set_popup_active_project(
    state: State<'_, PopupState>,
    project_id: Option<String>,
) -> Result<(), String> {
    let mut lock = state
        .selected_project_id
        .lock()
        .map_err(|e| e.to_string())?;
    *lock = project_id;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WorkArea {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CalculatedPopupPosition {
    pub x: f64,
    pub y: f64,
}

/// Computes the DPI-aware position of the popup near the cursor, flipping above the
/// cursor if colliding with the bottom edge / taskbar, and clamping horizontally.
pub fn calculate_popup_position(
    cursor_x: f64,
    cursor_y: f64,
    popup_width: f64,
    popup_height: f64,
    work_area: WorkArea,
) -> CalculatedPopupPosition {
    const PADDING: f64 = 12.0;

    let mut y = cursor_y + PADDING;
    if y + popup_height > work_area.bottom - PADDING {
        let flipped_y = cursor_y - popup_height - PADDING;
        if flipped_y >= work_area.top + PADDING {
            y = flipped_y;
        } else {
            y = (work_area.bottom - popup_height - PADDING).max(work_area.top + PADDING);
        }
    }

    let min_x = work_area.left + PADDING;
    let max_x = (work_area.right - popup_width - PADDING).max(min_x);
    let x = cursor_x.clamp(min_x, max_x);

    CalculatedPopupPosition { x, y }
}

#[cfg(windows)]
pub fn position_popup_near_cursor(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::Foundation::{HWND, POINT};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

    unsafe {
        let mut pt = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut pt) == 0 {
            let _ = window.center();
            return;
        }

        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        if hmon.is_null() {
            let _ = window.center();
            return;
        }

        let mut mi: MONITORINFO = std::mem::zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(hmon, &mut mi) == 0 {
            let _ = window.center();
            return;
        }

        let dpi = if let Ok(hwnd) = window.hwnd() {
            let win_dpi = GetDpiForWindow(hwnd.0 as HWND);
            if win_dpi > 0 { win_dpi } else { 96 }
        } else {
            96
        };

        let scale = if dpi > 0 { dpi as f64 / 96.0 } else { 1.0 };

        let cursor_x = pt.x as f64 / scale;
        let cursor_y = pt.y as f64 / scale;

        let work = WorkArea {
            left: mi.rcWork.left as f64 / scale,
            top: mi.rcWork.top as f64 / scale,
            right: mi.rcWork.right as f64 / scale,
            bottom: mi.rcWork.bottom as f64 / scale,
        };

        let (popup_width, popup_height) = if let Ok(size) = window.outer_size() {
            (size.width as f64 / scale, size.height as f64 / scale)
        } else {
            (458.0, 500.0)
        };

        let pos = calculate_popup_position(cursor_x, cursor_y, popup_width, popup_height, work);
        let _ = window.set_position(tauri::Position::Logical(tauri::LogicalPosition {
            x: pos.x,
            y: pos.y,
        }));
    }
}

#[cfg(not(windows))]
pub fn position_popup_near_cursor(window: &tauri::WebviewWindow) {
    let _ = window.center();
}

#[tauri::command]
pub async fn hide_popup(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("popup") {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn show_popup(
    app: AppHandle,
    state: State<'_, PopupState>,
    prompt: Option<String>,
) -> Result<(), String> {
    use tauri::Emitter;

    if let Some(p) = prompt.as_ref() {
        if let Ok(mut lock) = state.captured_prompt.lock() {
            *lock = Some(p.clone());
        }
    }

    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    if let Ok(mut lock) = state.capture_timestamp.lock() {
        *lock = timestamp;
    }

    let (current_hwnd, current_proc) = crate::clipboard::get_foreground_window_info();
    #[cfg(windows)]
    let main_hwnd = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let main_hwnd: Option<isize> = None;

    let is_from_main = current_hwnd.is_some() && current_hwnd == main_hwnd;
    if !is_from_main {
        if let Ok(mut lock) = state.target_hwnd.lock() {
            if lock.is_none() {
                *lock = current_hwnd;
            }
        }
        if let Ok(mut lock) = state.target_process.lock() {
            if lock.is_none() {
                *lock = current_proc;
            }
        }
    } else if let Ok(mut lock) = state.target_hwnd.lock() {
        if *lock == main_hwnd {
            *lock = None;
        }
    }

    let captured_prompt = state
        .captured_prompt
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let selected_project_id = state
        .selected_project_id
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let target_process = state
        .target_process
        .lock()
        .ok()
        .and_then(|g| g.clone());

    let app_for_projects = app.clone();
    let available_projects =
        tokio::task::spawn_blocking(move || store::list_projects(&app_for_projects))
            .await
            .map_err(|e| e.to_string())?
            .unwrap_or_default();

    let payload = PopupContextInfo {
        captured_prompt,
        selected_project_id,
        available_projects,
        target_process,
        auto_sharpen: false,
        timestamp,
    };

    if let Some(window) = app.get_webview_window("popup") {
        position_popup_near_cursor(&window);
        let _ = window.emit("popup-opened", payload);
        window.show().map_err(|e| e.to_string())?;
        let _ = window.set_focus();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.emit("onboarding-popup-opened", ());
    }
    Ok(())
}

#[tauri::command]
pub async fn copy_sharpened_text(app: AppHandle, text: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        crate::clipboard::write_text_with_exclusion_async(&text).await?;
    }
    #[cfg(not(windows))]
    {
        let clipboard = app.clipboard();
        clipboard
            .write_text(text)
            .map_err(|e| format!("Failed to copy prompt to clipboard: {e}"))?;
    }

    if let Some(stats_state) = app.try_state::<crate::stats::StatsState>() {
        stats_state.record_copied(&app);
    }

    Ok(())
}

#[tauri::command]
pub async fn apply_sharpened_text(
    app: AppHandle,
    text: String,
) -> Result<ApplySharpenedResult, String> {
    if let Some(window) = app.get_webview_window("popup") {
        let _ = window.hide();
    }

    #[cfg(windows)]
    let backup = crate::clipboard::backup_clipboard_for_paste().await;
    #[cfg(not(windows))]
    let prior_clipboard_text = app
        .clipboard()
        .read_text()
        .ok()
        .filter(|s| !s.trim().is_empty());

    #[cfg(windows)]
    {
        crate::clipboard::write_text_with_exclusion_async(&text).await?;
    }
    #[cfg(not(windows))]
    {
        app.clipboard()
            .write_text(text)
            .map_err(|e| format!("Failed to copy prompt to clipboard: {e}"))?;
    }

    let (target_hwnd, target_process) = if let Some(state) = app.try_state::<PopupState>() {
        let hwnd = state.target_hwnd.lock().ok().and_then(|h| *h);
        let proc = state.target_process.lock().ok().and_then(|p| p.clone());
        (hwnd, proc)
    } else {
        (None, None)
    };

    if let Some(hwnd) = target_hwnd {
        let restored = crate::clipboard::restore_target_focus(hwnd);
        let mut is_foreground = false;

        if restored {
            for _ in 0..6 {
                if crate::clipboard::is_target_foreground(hwnd) {
                    is_foreground = true;
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            if !is_foreground {
                is_foreground = crate::clipboard::is_target_foreground(hwnd);
            }
        }

        // Only simulate paste if target focus succeeded and the target window owns foreground.
        // Otherwise leave the sharpened prompt in the clipboard and notify the frontend.
        if restored && is_foreground {
            if let Some(stats_state) = app.try_state::<crate::stats::StatsState>() {
                stats_state.record_applied(&app);
            }

            let is_terminal = crate::clipboard::is_terminal_process(target_process.as_deref());
            crate::clipboard::simulate_paste(is_terminal);

            // Allow target apps (Electron, browsers, terminals) time to read the pasted buffer
            tokio::time::sleep(std::time::Duration::from_millis(150)).await;

            #[cfg(windows)]
            {
                let _ = crate::clipboard::restore_clipboard_after_paste(&app, backup).await;
            }
            #[cfg(not(windows))]
            {
                let clipboard = app.clipboard();
                if let Some(prior) = prior_clipboard_text {
                    let _ = clipboard.write_text(prior);
                } else {
                    let _ = clipboard.clear();
                }
            }

            return Ok(ApplySharpenedResult {
                pasted: true,
                copied_to_clipboard: false,
                status: "pasted".to_string(),
            });
        }
    }

    if let Some(stats_state) = app.try_state::<crate::stats::StatsState>() {
        stats_state.record_copied(&app);
    }

    if let Some(window) = app.get_webview_window("popup") {
        let _ = window.show();
    }

    Ok(ApplySharpenedResult {
        pasted: false,
        copied_to_clipboard: true,
        status: "copied_to_clipboard".to_string(),
    })
}

#[tauri::command]
pub async fn apply_prompt_and_hide(
    app: AppHandle,
    prompt: String,
) -> Result<ApplySharpenedResult, String> {
    apply_sharpened_text(app, prompt).await
}

#[tauri::command]
pub async fn open_settings(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    use tauri::Emitter;

    if let Some(popup) = app.get_webview_window("popup") {
        let _ = popup.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
        if let Some(target_tab) = tab.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            let _ = main.emit("navigate-settings-tab", target_tab);
        }
    }
    Ok(())
}

pub const OFFICIAL_WEBSITE_URL: &str = "https://getexord.xyz";

pub fn validate_external_url(raw: &str) -> Result<&'static str, String> {
    if raw.trim() == OFFICIAL_WEBSITE_URL {
        Ok(OFFICIAL_WEBSITE_URL)
    } else {
        Err("Unsupported external URL".to_string())
    }
}

#[cfg(windows)]
fn open_url_in_browser(url: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let op: Vec<u16> = "open\0".encode_utf16().collect();
    let target: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
    let res = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if (res as isize) <= 32 {
        Err(format!("Failed to open browser URL (code {})", res as isize))
    } else {
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn open_url_in_browser(url: &str) -> Result<(), String> {
    std::process::Command::new("open")
        .arg(url)
        .spawn()
        .map_err(|e| format!("Failed to open browser URL: {e}"))?;
    Ok(())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn open_url_in_browser(url: &str) -> Result<(), String> {
    std::process::Command::new("xdg-open")
        .arg(url)
        .spawn()
        .map_err(|e| format!("Failed to open browser URL: {e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let validated = validate_external_url(&url)?;
    tokio::task::spawn_blocking(move || open_url_in_browser(validated))
        .await
        .map_err(|e| format!("Browser opener task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_calculate_popup_position_normal_below() {
        let work = WorkArea {
            left: 0.0,
            top: 0.0,
            right: 1920.0,
            bottom: 1040.0,
        };
        let pos = calculate_popup_position(500.0, 300.0, 412.0, 500.0, work);
        // Default: cursor_y + 12.0 = 312.0
        assert_eq!(pos.x, 500.0);
        assert_eq!(pos.y, 312.0);
    }

    #[test]
    fn test_calculate_popup_position_flip_above_bottom_edge() {
        let work = WorkArea {
            left: 0.0,
            top: 0.0,
            right: 1920.0,
            bottom: 1040.0,
        };
        // cursor near bottom edge (y=800): 800 + 12 + 500 = 1312 > 1028 (overflows)
        let pos = calculate_popup_position(500.0, 800.0, 412.0, 500.0, work);
        // Flipped above: 800 - 500 - 12 = 288.0
        assert_eq!(pos.x, 500.0);
        assert_eq!(pos.y, 288.0);
    }

    #[test]
    fn test_calculate_popup_position_clamp_right_edge() {
        let work = WorkArea {
            left: 0.0,
            top: 0.0,
            right: 1920.0,
            bottom: 1040.0,
        };
        // cursor near right edge (x=1850): max_x is 1920 - 412 - 12 = 1496.0
        let pos = calculate_popup_position(1850.0, 300.0, 412.0, 500.0, work);
        assert_eq!(pos.x, 1496.0);
        assert_eq!(pos.y, 312.0);
    }

    #[test]
    fn test_calculate_popup_position_clamp_left_edge() {
        let work = WorkArea {
            left: 0.0,
            top: 0.0,
            right: 1920.0,
            bottom: 1040.0,
        };
        // cursor near left edge (x=2): min_x is 0 + 12 = 12.0
        let pos = calculate_popup_position(2.0, 300.0, 412.0, 500.0, work);
        assert_eq!(pos.x, 12.0);
        assert_eq!(pos.y, 312.0);
    }

    #[test]
    fn test_calculate_popup_position_multi_monitor_offset() {
        // Secondary monitor placed to the right: left=1920, right=3840
        let work = WorkArea {
            left: 1920.0,
            top: 0.0,
            right: 3840.0,
            bottom: 1080.0,
        };
        let pos = calculate_popup_position(2500.0, 400.0, 412.0, 500.0, work);
        assert_eq!(pos.x, 2500.0);
        assert_eq!(pos.y, 412.0);

        // Near right edge of second monitor
        let pos_edge = calculate_popup_position(3800.0, 400.0, 412.0, 500.0, work);
        assert_eq!(pos_edge.x, 3840.0 - 412.0 - 12.0);
    }

    #[test]
    fn test_validate_external_url_allows_only_official_website() {
        assert_eq!(
            validate_external_url("https://getexord.xyz").unwrap(),
            OFFICIAL_WEBSITE_URL
        );
        assert!(validate_external_url("https://getexord.xyz/go").is_err());
        assert!(validate_external_url("https://discord.gg/C6bsqpbh2e").is_err());
        assert!(validate_external_url("https://evil.example.com").is_err());
        assert!(validate_external_url("file:///C:/Windows/System32/calc.exe").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
    }
}
