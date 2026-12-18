//! Linux implementation of [`Platform`].
//!
//! Wayland is the main target. A Wayland client can neither read the active window nor
//! inject key presses without the `RemoteDesktop` portal / `libei` (not used on purpose),
//! so the safe default is: read the `PRIMARY` selection when the compositor allows it,
//! write the result to the clipboard and let the user press `Ctrl+V`
//! (`PasteOutcome::ManualPasteRequired`). X11 gets the same behaviour, best effort.
//!
//! This code is compiled on Linux only; the logic that can be tested everywhere lives in
//! `platform::session`.

mod clipboard;
pub mod portal;

use super::session::{detect_session, GlobalHotkey, SessionType};
use super::{
    Capabilities, CaptureMethod, CaptureOutcome, Foreground, PasteMethod, PasteOutcome, Platform,
    Target,
};
use std::time::Duration;
use tauri::AppHandle;

#[derive(Debug, Default, Clone, Copy)]
pub struct LinuxPlatform;

/// Longest time the `PRIMARY` selection read may delay the popup.
const PRIMARY_READ_TIMEOUT: Duration = Duration::from_millis(700);

pub fn current_session() -> SessionType {
    detect_session(
        std::env::var("XDG_SESSION_TYPE").ok().as_deref(),
        std::env::var("WAYLAND_DISPLAY").ok().as_deref(),
        std::env::var("DISPLAY").ok().as_deref(),
    )
}

/// `true` when running from an AppImage, the only Linux install the updater can replace.
pub fn is_appimage() -> bool {
    std::env::var_os("APPIMAGE").is_some()
}

fn global_hotkey_for(session: SessionType, portal_active: bool) -> GlobalHotkey {
    match session {
        SessionType::X11 => GlobalHotkey::Native,
        SessionType::Wayland if portal_active => GlobalHotkey::Portal,
        _ => GlobalHotkey::CliOnly,
    }
}

impl Platform for LinuxPlatform {
    /// Text-only restore is never needed here (nothing is pasted), so no snapshot is taken:
    /// the user's clipboard is not read, and non-text content is never touched.
    type Snapshot = Option<String>;

    fn capabilities(&self) -> Capabilities {
        let session = current_session();
        Capabilities {
            platform: "linux",
            session,
            global_hotkey: global_hotkey_for(session, portal::is_active()),
            self_update: is_appimage(),
            capture: CaptureMethod::PrimarySelection,
            paste: PasteMethod::None,
            clipboard_exclusion: true,
            active_window: false,
            popup_at_cursor: false,
        }
    }

    fn foreground_window(&self) -> Foreground {
        Foreground::default()
    }

    fn window_target(&self, _window: &tauri::WebviewWindow) -> Option<Target> {
        None
    }

    fn position_popup_near_cursor(&self, window: &tauri::WebviewWindow) {
        let _ = window.center();
    }

    fn open_url(&self, url: &str) -> Result<(), String> {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open browser URL: {e}"))?;
        Ok(())
    }

    fn restore_target_focus(&self, _target: &Target) -> bool {
        false
    }

    fn is_target_foreground(&self, _target: &Target) -> bool {
        false
    }

    fn simulate_paste(&self, _is_terminal: bool) -> PasteOutcome {
        PasteOutcome::ManualPasteRequired
    }

    async fn capture_selected_text(&self, _app: &AppHandle) -> CaptureOutcome {
        let read = tokio::task::spawn_blocking(clipboard::read_primary_selection);
        let text = match tokio::time::timeout(PRIMARY_READ_TIMEOUT, read).await {
            Ok(Ok(text)) => text,
            _ => None,
        };
        match text {
            Some(text) => CaptureOutcome {
                method: CaptureMethod::PrimarySelection,
                text: Some(text),
            },
            None => CaptureOutcome {
                method: CaptureMethod::None,
                text: None,
            },
        }
    }

    async fn write_clipboard_text(&self, _app: &AppHandle, text: &str) -> Result<(), String> {
        let text = text.to_string();
        tokio::task::spawn_blocking(move || clipboard::write_text_and_serve(text))
            .await
            .map_err(|e| format!("Clipboard task failed: {e}"))?
    }

    async fn backup_clipboard(&self, _app: &AppHandle) -> Self::Snapshot {
        None
    }

    async fn restore_clipboard(
        &self,
        _app: &AppHandle,
        _snapshot: Self::Snapshot,
    ) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hotkey_mode_follows_session_and_portal_state() {
        assert_eq!(global_hotkey_for(SessionType::X11, false), GlobalHotkey::Native);
        assert_eq!(global_hotkey_for(SessionType::Wayland, true), GlobalHotkey::Portal);
        assert_eq!(global_hotkey_for(SessionType::Wayland, false), GlobalHotkey::CliOnly);
        assert_eq!(global_hotkey_for(SessionType::Other, true), GlobalHotkey::CliOnly);
    }

    #[test]
    fn linux_never_claims_to_paste() {
        assert_eq!(LinuxPlatform.simulate_paste(false), PasteOutcome::ManualPasteRequired);
        assert_eq!(LinuxPlatform.capabilities().paste, PasteMethod::None);
    }
}
