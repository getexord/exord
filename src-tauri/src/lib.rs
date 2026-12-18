pub mod commands;
pub mod clipboard;
pub mod keyring;
pub mod platform;
pub mod project;
pub mod provider;
pub mod security;
pub mod shortcut;
pub mod stats;
pub mod storage;

use crate::platform::Platform as _;
use tauri::{
    menu::{IconMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::ShortcutState;

/// Command line flag that makes a running instance open the popup.
pub const TRIGGER_FLAG: &str = "--trigger";

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(popup) = app.get_webview_window("popup") {
        let _ = popup.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
}

struct CaptureInFlightGuard(tauri::AppHandle);

impl Drop for CaptureInFlightGuard {
    fn drop(&mut self) {
        if let Some(state) = self.0.try_state::<commands::popup::PopupState>() {
            state
                .capture_in_flight
                .store(false, std::sync::atomic::Ordering::SeqCst);
        }
    }
}

pub(crate) fn trigger_popup_capture(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<commands::popup::PopupState>() {
        if state
            .capture_in_flight
            .compare_exchange(
                false,
                true,
                std::sync::atomic::Ordering::SeqCst,
                std::sync::atomic::Ordering::SeqCst,
            )
            .is_err()
        {
            return;
        }
    }

    let platform = crate::platform::current();
    let crate::platform::Foreground {
        target,
        process: target_process,
    } = platform.foreground_window();
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let _capture_guard = CaptureInFlightGuard(app_handle.clone());
        let text = crate::platform::current()
            .capture_selected_text(&app_handle)
            .await
            .text;

        let app_for_proj = app_handle.clone();
        let (available_projects, last_project_id) = tokio::task::spawn_blocking(move || {
            let projects = crate::project::store::list_projects(&app_for_proj).unwrap_or_default();
            let last = commands::settings::load_settings_sync(&app_for_proj)
                .ok()
                .and_then(|s| s.last_project_id);
            (projects, last)
        })
        .await
        .unwrap_or_default();

        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let mut selected_project_id = None;
        let mut auto_selected = None;
        if let Some(state) = app_handle.try_state::<commands::popup::PopupState>() {
            if let Ok(mut lock) = state.target.lock() {
                *lock = target;
            }
            if let Ok(mut lock) = state.target_process.lock() {
                *lock = target_process.clone();
            }
            if let Ok(mut lock) = state.captured_prompt.lock() {
                *lock = text.clone();
            }
            if let Ok(mut lock) = state.capture_timestamp.lock() {
                *lock = timestamp;
            }
            if let Ok(mut lock) = state.selected_project_id.lock() {
                if let Some(ref sel_id) = *lock {
                    if sel_id != "none" && !available_projects.iter().any(|p| &p.id == sel_id) {
                        *lock = None;
                    }
                }
            }
            let (selected, auto) = commands::popup::refresh_auto_selection(
                &state,
                text.as_deref(),
                &available_projects,
                last_project_id.as_deref(),
            );
            selected_project_id = selected;
            auto_selected = auto;
        }

        let payload = commands::popup::PopupContextInfo {
            captured_prompt: text,
            selected_project_id,
            available_projects,
            target_process,
            auto_sharpen: false,
            timestamp,
            auto_selected,
        };

        if let Some(window) = app_handle.get_webview_window("popup") {
            commands::popup::position_popup_near_cursor(&window);
            let _ = window.emit("popup-opened", payload);
            let _ = window.show();
            // Only focus popup if user didn't switch away from the target window during capture.
            let current_fg = crate::platform::current().foreground_window().target;
            if current_fg == target {
                let _ = window.set_focus();
            }
        }
        if let Some(main) = app_handle.get_webview_window("main") {
            let _ = main.emit("onboarding-popup-opened", ());
        }
    });
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // `exord --trigger` (bound to a key in the desktop environment) asks the
            // running instance to open the popup, like the global shortcut does.
            if args.iter().any(|arg| arg == TRIGGER_FLAG) {
                trigger_popup_capture(app);
            } else {
                show_main_window(app);
            }
        }))
        .manage(commands::popup::PopupState::default())
        .manage(stats::StatsState::default())
        .manage(storage::RecoveryWarnings::default())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        trigger_popup_capture(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let saved_stats = stats::StatsState::load_from_disk(app.handle());
            if let Some(state) = app.try_state::<stats::StatsState>() {
                if let Ok(mut lock) = state.data.lock() {
                    if let Ok(saved) = saved_stats.data.lock() {
                        *lock = saved.clone();
                    }
                }
            }

            let initial_shortcut = commands::settings::load_settings_sync(app.handle())
                .map(|s| s.shortcut)
                .unwrap_or_else(|_| crate::shortcut::DEFAULT_SHORTCUT.to_string());
            match crate::shortcut::register_custom_shortcut(app.handle(), &initial_shortcut) {
                Ok(_normalized) => {
                    // Wayland: the shortcut goes through the desktop portal instead.
                    #[cfg(target_os = "linux")]
                    if platform::linux::current_session() == platform::SessionType::Wayland {
                        platform::linux::portal::start(app.handle().clone(), _normalized);
                    }
                }
                Err(err) => {
                    if let Some(warn_state) = app.try_state::<storage::RecoveryWarnings>() {
                        warn_state.push(&format!("shortcut:{err}"));
                    }
                }
            }

            let icon = match app.default_window_icon() {
                Some(icon) => icon.clone(),
                None => {
                    return Err(Box::new(std::io::Error::new(
                        std::io::ErrorKind::NotFound,
                        "Default window icon not found",
                    )));
                }
            };

            let brand_header = IconMenuItem::with_id(
                app,
                "brand_header",
                "Exord",
                true,
                Some(icon.clone()),
                None::<&str>,
            )?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Exord", true, None::<&str>)?;

            let menu = Menu::with_items(app, &[&brand_header, &sep1, &settings, &sep2, &quit])?;

            let tray_builder = TrayIconBuilder::new()
                .tooltip("Exord")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "brand_header" | "settings" => {
                        show_main_window(app);
                    }
                    "quit" => {
                        crate::shortcut::unregister_all_shortcuts(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            let _ = tray_builder.icon(icon).build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            WindowEvent::Focused(false) => {
                if window.label() == "popup" {
                    let is_thinking = window
                        .app_handle()
                        .try_state::<commands::popup::PopupState>()
                        .map(|s| s.is_sharpening.load(std::sync::atomic::Ordering::SeqCst))
                        .unwrap_or(false);
                    if !is_thinking {
                        let _ = window.hide();
                    }
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::keyring::set_api_key,
            commands::keyring::has_api_key,
            commands::keyring::delete_api_key,
            commands::keyring::list_api_keys,
            commands::keyring::add_api_key,
            commands::keyring::delete_api_key_by_id,
            commands::keyring::verify_api_key,
            commands::keyring::verify_all_api_keys,
            commands::keyring::get_license_tier,
            commands::settings::get_settings,
            commands::settings::save_settings,
            commands::settings::update_global_shortcut,
            commands::provider::test_provider_connection,
            commands::provider::sharpen_prompt,
            commands::provider::preview_sharpen_payload,
            commands::provider::get_providers,
            commands::provider::save_providers,
            commands::popup::get_captured_prompt,
            commands::popup::get_popup_context,
            commands::popup::get_popup_capture_state,
            commands::popup::set_popup_active_project,
            commands::popup::hide_popup,
            commands::popup::show_popup,
            commands::popup::cancel_sharpen,
            commands::popup::apply_sharpened_text,
            commands::popup::apply_prompt_and_hide,
            commands::popup::copy_sharpened_text,
            commands::popup::open_settings,
            commands::popup::open_external_url,
            commands::platform::get_capabilities,
            commands::platform::configure_global_shortcut_portal,
            commands::projects::scan_project,
            commands::projects::generate_start_prompt,
            commands::projects::get_projects,
            commands::projects::save_project,
            commands::projects::delete_project,
            commands::projects::pick_project_folder,
            provider::models::list_models,
            stats::get_stats,
            stats::record_stat_action,
            stats::reset_stats,
            stats::get_stats_summary,
            storage::get_config_recovery_warnings,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                crate::shortcut::unregister_all_shortcuts(app_handle);
            }
        });
}
