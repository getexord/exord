use crate::platform::{self, Foreground, PasteMethod, PasteOutcome, Platform, Target};
use crate::project::store::{self, RegisteredProject};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub struct PopupState {
    pub captured_prompt: Mutex<Option<String>>,
    pub target: Mutex<Option<Target>>,
    pub target_process: Mutex<Option<String>>,
    pub selected_project_id: Mutex<Option<String>>,
    /// Why `selected_project_id` was chosen automatically (`"path"` or `"last"`); `None`
    /// when the user picked it (or nothing is selected).
    pub selection_auto: Mutex<Option<String>>,
    pub capture_timestamp: Mutex<u64>,
    pub capture_in_flight: AtomicBool,
    pub is_sharpening: AtomicBool,
    /// The current capture should be improved at once. Cleared when a request starts, so
    /// a reloaded popup does not send it again.
    pub auto_sharpen: AtomicBool,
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
    /// `"path"` / `"last"` when the selected project was chosen automatically.
    #[serde(default)]
    pub auto_selected: Option<String>,
}

/// Chooses a project without the user: the one the prompt's explicit paths point to,
/// else the one used last. Returns the project id and the reason.
pub fn choose_auto_project(
    prompt: Option<&str>,
    projects: &[RegisteredProject],
    last_project_id: Option<&str>,
) -> Option<(String, &'static str)> {
    if let Some(id) = prompt.and_then(|p| crate::project::matcher::match_project(p, projects)) {
        return Some((id, "path"));
    }
    last_project_id
        .filter(|last| projects.iter().any(|p| p.id == *last))
        .map(|last| (last.to_string(), "last"))
}

/// Keeps the popup's project selection up to date for a new prompt. A project the user
/// picked stays; an automatic choice is re-evaluated every time. Returns the selection
/// and the automatic reason, if any.
pub fn refresh_auto_selection(
    state: &PopupState,
    prompt: Option<&str>,
    projects: &[RegisteredProject],
    last_project_id: Option<&str>,
) -> (Option<String>, Option<String>) {
    let (Ok(mut selected), Ok(mut auto)) =
        (state.selected_project_id.lock(), state.selection_auto.lock())
    else {
        return (None, None);
    };
    if selected.is_some() && auto.is_none() {
        return (selected.clone(), None);
    }
    match choose_auto_project(prompt, projects, last_project_id) {
        Some((id, reason)) => {
            *selected = Some(id);
            *auto = Some(reason.to_string());
        }
        None => {
            *selected = None;
            *auto = None;
        }
    }
    (selected.clone(), auto.clone())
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
    let auto_selected = state.selection_auto.lock().ok().and_then(|a| a.clone());
    if selected_project_id.is_none() {
        // The stale selection above was dropped; an automatic reason no longer applies.
        if let Ok(mut lock) = state.selection_auto.lock() {
            *lock = None;
        }
    }

    Ok(PopupContextInfo {
        captured_prompt,
        selected_project_id: selected_project_id.clone(),
        available_projects,
        target_process,
        auto_sharpen: state.auto_sharpen.load(std::sync::atomic::Ordering::SeqCst),
        timestamp,
        auto_selected: selected_project_id.and(auto_selected),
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
    app: AppHandle,
    state: State<'_, PopupState>,
    project_id: Option<String>,
) -> Result<(), String> {
    {
        let mut lock = state
            .selected_project_id
            .lock()
            .map_err(|e| e.to_string())?;
        *lock = project_id.clone();
    }
    // A choice made by the user is never replaced automatically.
    if let Ok(mut auto) = state.selection_auto.lock() {
        *auto = None;
    }
    // Remember real projects only: "none" is a per-prompt choice.
    if let Some(id) = project_id.filter(|id| id != "none") {
        let _ = crate::commands::settings::set_last_project_id(app, Some(id)).await;
    }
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

pub fn position_popup_near_cursor(window: &tauri::WebviewWindow) {
    platform::current().position_popup_near_cursor(window);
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

    state
        .auto_sharpen
        .store(false, std::sync::atomic::Ordering::SeqCst);
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    if let Ok(mut lock) = state.capture_timestamp.lock() {
        *lock = timestamp;
    }

    let platform = platform::current();
    let Foreground {
        target: current_target,
        process: current_proc,
    } = platform.foreground_window();
    let main_target = app
        .get_webview_window("main")
        .and_then(|w| platform.window_target(&w));

    let is_from_main = current_target.is_some() && current_target == main_target;
    if !is_from_main {
        if let Ok(mut lock) = state.target.lock() {
            if lock.is_none() {
                *lock = current_target;
            }
        }
        if let Ok(mut lock) = state.target_process.lock() {
            if lock.is_none() {
                *lock = current_proc;
            }
        }
    } else if let Ok(mut lock) = state.target.lock() {
        if *lock == main_target {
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
    let (available_projects, last_project_id) = tokio::task::spawn_blocking(move || {
        let projects = store::list_projects(&app_for_projects).unwrap_or_default();
        let last = crate::commands::settings::load_settings_sync(&app_for_projects)
            .ok()
            .and_then(|s| s.last_project_id);
        (projects, last)
    })
    .await
    .map_err(|e| e.to_string())?;

    // A stored selection that no longer exists is dropped before choosing automatically.
    if let Ok(mut lock) = state.selected_project_id.lock() {
        if let Some(sel) = lock.as_ref() {
            if sel != "none" && !available_projects.iter().any(|p| &p.id == sel) {
                *lock = None;
            }
        }
    }
    let (selected_project_id, auto_selected) = if prompt.is_some() || captured_prompt.is_some() {
        refresh_auto_selection(
            &state,
            captured_prompt.as_deref(),
            &available_projects,
            last_project_id.as_deref(),
        )
    } else {
        (selected_project_id, None)
    };

    let payload = PopupContextInfo {
        captured_prompt,
        selected_project_id,
        available_projects,
        target_process,
        auto_sharpen: false,
        timestamp,
        auto_selected,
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
    platform::current().write_clipboard_text(&app, &text).await?;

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

    let platform = platform::current();
    let backup = platform.backup_clipboard(&app).await;
    platform.write_clipboard_text(&app, &text).await?;

    let (target, target_process) = if let Some(state) = app.try_state::<PopupState>() {
        let target = state.target.lock().ok().and_then(|t| *t);
        let proc = state.target_process.lock().ok().and_then(|p| p.clone());
        (target, proc)
    } else {
        (None, None)
    };

    if let Some(target) = target {
        let restored = platform.restore_target_focus(&target);
        let mut is_foreground = false;

        if restored {
            for _ in 0..6 {
                if platform.is_target_foreground(&target) {
                    is_foreground = true;
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            if !is_foreground {
                is_foreground = platform.is_target_foreground(&target);
            }
        }

        // Only simulate paste if target focus succeeded and the target window owns foreground.
        // Otherwise leave the sharpened prompt in the clipboard and notify the frontend.
        if restored && is_foreground {
            let is_terminal = crate::clipboard::is_terminal_process(target_process.as_deref());
            if platform.simulate_paste(is_terminal) == PasteOutcome::Pasted {
                if let Some(stats_state) = app.try_state::<crate::stats::StatsState>() {
                    stats_state.record_applied(&app);
                }

                // Allow target apps (Electron, browsers, terminals) time to read the pasted buffer
                tokio::time::sleep(std::time::Duration::from_millis(150)).await;

                let _ = platform.restore_clipboard(&app, backup).await;

                return Ok(ApplySharpenedResult {
                    pasted: true,
                    copied_to_clipboard: false,
                    status: "pasted".to_string(),
                });
            }
        }
    }

    if let Some(stats_state) = app.try_state::<crate::stats::StatsState>() {
        stats_state.record_copied(&app);
    }

    // Where pasting is simulated, a failed paste brings the popup back so the user sees
    // why. Where it never is (Linux), copying is the expected outcome: stay hidden.
    if platform.capabilities().paste == PasteMethod::SimulatedPaste {
        if let Some(window) = app.get_webview_window("popup") {
            let _ = window.show();
        }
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

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let validated = validate_external_url(&url)?;
    tokio::task::spawn_blocking(move || platform::current().open_url(validated))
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

    #[test]
    fn test_validate_external_url_trims_whitespace_and_rejects_variants() {
        assert!(validate_external_url("  https://getexord.xyz\n").is_ok());
        assert!(validate_external_url("http://getexord.xyz").is_err());
        assert!(validate_external_url("https://getexord.xyz/").is_err());
        assert!(validate_external_url("").is_err());
    }

    #[test]
    fn test_calculate_popup_position_exact_fit_does_not_flip() {
        let work = WorkArea { left: 0.0, top: 0.0, right: 1920.0, bottom: 1040.0 };
        // cursor_y + 12 + 400 == bottom - PADDING (1028) is not an overflow.
        let pos = calculate_popup_position(500.0, 616.0, 412.0, 400.0, work);
        assert_eq!(pos.y, 628.0);
        // One pixel more overflows and flips above the cursor.
        let flipped = calculate_popup_position(500.0, 617.0, 412.0, 400.0, work);
        assert_eq!(flipped.y, 617.0 - 400.0 - 12.0);
    }

    #[test]
    fn test_calculate_popup_position_pins_to_bottom_when_neither_side_fits() {
        // Short work area: below overflows and above would leave the top padding.
        let work = WorkArea { left: 0.0, top: 0.0, right: 1920.0, bottom: 600.0 };
        let pos = calculate_popup_position(500.0, 300.0, 412.0, 500.0, work);
        assert_eq!(pos.y, 600.0 - 500.0 - 12.0);
    }

    #[test]
    fn test_calculate_popup_position_popup_taller_than_work_area_stays_at_top_padding() {
        let work = WorkArea { left: 0.0, top: 0.0, right: 1920.0, bottom: 400.0 };
        let pos = calculate_popup_position(500.0, 200.0, 412.0, 500.0, work);
        assert_eq!(pos.y, 12.0);
    }

    #[test]
    fn test_calculate_popup_position_popup_wider_than_work_area_stays_at_left_padding() {
        let work = WorkArea { left: 0.0, top: 0.0, right: 300.0, bottom: 1040.0 };
        let pos = calculate_popup_position(250.0, 300.0, 412.0, 500.0, work);
        assert_eq!(pos.x, 12.0);
    }

    #[test]
    fn test_apply_sharpened_result_serializes_camel_case() {
        let json = serde_json::to_value(ApplySharpenedResult {
            pasted: false,
            copied_to_clipboard: true,
            status: "copied_to_clipboard".to_string(),
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "pasted": false,
                "copiedToClipboard": true,
                "status": "copied_to_clipboard"
            })
        );
    }

    #[test]
    fn test_popup_context_info_serializes_snake_case_and_defaults_timestamp() {
        let info = PopupContextInfo {
            captured_prompt: Some("p".to_string()),
            selected_project_id: None,
            available_projects: vec![],
            target_process: Some("Code.exe".to_string()),
            auto_sharpen: false,
            timestamp: 7,
            auto_selected: None,
        };
        let json = serde_json::to_value(&info).unwrap();
        assert_eq!(json["captured_prompt"], "p");
        assert_eq!(json["target_process"], "Code.exe");
        assert_eq!(json["timestamp"], 7);

        let parsed: PopupContextInfo = serde_json::from_str(
            r#"{"captured_prompt":null,"selected_project_id":null,"available_projects":[],"target_process":null,"auto_sharpen":false}"#,
        )
        .unwrap();
        assert_eq!(parsed.timestamp, 0);
    }

    fn project(id: &str, path: &str) -> RegisteredProject {
        RegisteredProject {
            id: id.to_string(),
            name: id.to_string(),
            path: path.to_string(),
            start_prompt: String::new(),
            last_scanned_at: String::new(),
            external_api_consent: false,
        }
    }

    #[test]
    fn test_choose_auto_project_prefers_paths_over_last_used() {
        let projects = vec![project("a", "/work/a"), project("b", "/work/b")];
        assert_eq!(
            choose_auto_project(Some("fix /work/b/src/x.rs"), &projects, Some("a")),
            Some(("b".to_string(), "path"))
        );
        assert_eq!(
            choose_auto_project(Some("no paths here"), &projects, Some("a")),
            Some(("a".to_string(), "last"))
        );
        assert_eq!(choose_auto_project(None, &projects, Some("gone")), None);
        assert_eq!(choose_auto_project(Some("x"), &projects, None), None);
    }

    #[test]
    fn test_refresh_auto_selection_keeps_manual_and_reevaluates_auto() {
        let projects = vec![project("a", "/work/a"), project("b", "/work/b")];
        let state = PopupState::default();

        // Nothing selected: the last used project is chosen and flagged as automatic.
        let (sel, auto) = refresh_auto_selection(&state, Some("hello"), &projects, Some("a"));
        assert_eq!((sel.as_deref(), auto.as_deref()), (Some("a"), Some("last")));

        // An automatic choice follows the next prompt.
        let (sel, auto) = refresh_auto_selection(&state, Some("see /work/b/f.rs"), &projects, Some("a"));
        assert_eq!((sel.as_deref(), auto.as_deref()), (Some("b"), Some("path")));

        // ...and disappears when nothing applies any more.
        let (sel, auto) = refresh_auto_selection(&state, Some("hello"), &projects, None);
        assert_eq!((sel, auto), (None, None));

        // A manual selection, including "none", is never replaced.
        *state.selected_project_id.lock().unwrap() = Some("none".to_string());
        let (sel, auto) = refresh_auto_selection(&state, Some("see /work/b/f.rs"), &projects, Some("a"));
        assert_eq!((sel.as_deref(), auto), (Some("none"), None));
    }

    #[test]
    fn test_popup_state_default_is_empty_and_idle() {
        use std::sync::atomic::Ordering;
        let state = PopupState::default();
        assert!(state.captured_prompt.lock().unwrap().is_none());
        assert!(state.target.lock().unwrap().is_none());
        assert!(state.target_process.lock().unwrap().is_none());
        assert!(state.selected_project_id.lock().unwrap().is_none());
        assert!(state.selection_auto.lock().unwrap().is_none());
        assert_eq!(*state.capture_timestamp.lock().unwrap(), 0);
        assert!(!state.capture_in_flight.load(Ordering::SeqCst));
        assert!(!state.is_sharpening.load(Ordering::SeqCst));
        assert!(!state.auto_sharpen.load(Ordering::SeqCst));
        assert_eq!(state.active_run_id.load(Ordering::SeqCst), 0);
    }
}
