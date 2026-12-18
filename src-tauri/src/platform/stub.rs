//! Platform without native window, input or clipboard-exclusion support.
//!
//! Every result is explicit: nothing is captured (`CaptureMethod::None`) and nothing is
//! pasted (`PasteOutcome::ManualPasteRequired`). The text is only written to the
//! ordinary clipboard and the user pastes it. Compiled on every OS so it stays tested.

use super::{
    Capabilities, CaptureMethod, CaptureOutcome, Foreground, GlobalHotkey, PasteMethod,
    PasteOutcome, Platform, SessionType, Target,
};
use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

#[derive(Debug, Default, Clone, Copy)]
pub struct StubPlatform;

impl Platform for StubPlatform {
    /// The previous clipboard text, if any.
    type Snapshot = Option<String>;

    fn capabilities(&self) -> Capabilities {
        Capabilities {
            platform: if cfg!(target_os = "linux") {
                "linux"
            } else if cfg!(target_os = "macos") {
                "macos"
            } else {
                "other"
            },
            session: SessionType::Other,
            global_hotkey: GlobalHotkey::Native,
            self_update: cfg!(not(target_os = "linux")),
            capture: CaptureMethod::None,
            paste: PasteMethod::None,
            clipboard_exclusion: false,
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

    #[cfg(target_os = "macos")]
    fn open_url(&self, url: &str) -> Result<(), String> {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open browser URL: {e}"))?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    fn open_url(&self, url: &str) -> Result<(), String> {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open browser URL: {e}"))?;
        Ok(())
    }

    #[cfg(not(unix))]
    fn open_url(&self, _url: &str) -> Result<(), String> {
        Err("Opening URLs is not supported on this platform".to_string())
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
        CaptureOutcome {
            method: CaptureMethod::None,
            text: None,
        }
    }

    async fn write_clipboard_text(&self, app: &AppHandle, text: &str) -> Result<(), String> {
        app.clipboard()
            .write_text(text.to_string())
            .map_err(|e| format!("Failed to copy prompt to clipboard: {e}"))
    }

    async fn backup_clipboard(&self, app: &AppHandle) -> Self::Snapshot {
        app.clipboard()
            .read_text()
            .ok()
            .filter(|s| !s.trim().is_empty())
    }

    async fn restore_clipboard(
        &self,
        app: &AppHandle,
        snapshot: Self::Snapshot,
    ) -> Result<(), String> {
        let clipboard = app.clipboard();
        match snapshot {
            Some(prior) => clipboard.write_text(prior),
            None => clipboard.clear(),
        }
        .map_err(|e| format!("Failed to restore clipboard: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stub_capabilities_are_explicitly_unsupported() {
        let caps = StubPlatform.capabilities();
        assert_eq!(caps.capture, CaptureMethod::None);
        assert_eq!(caps.paste, PasteMethod::None);
        assert!(!caps.clipboard_exclusion);
        assert!(!caps.active_window);
        assert!(!caps.popup_at_cursor);
    }

    #[test]
    fn stub_never_pretends_to_paste_or_focus() {
        let target = Target { id: 1 };
        assert_eq!(StubPlatform.simulate_paste(false), PasteOutcome::ManualPasteRequired);
        assert_eq!(StubPlatform.simulate_paste(true), PasteOutcome::ManualPasteRequired);
        assert!(!StubPlatform.restore_target_focus(&target));
        assert!(!StubPlatform.is_target_foreground(&target));
    }

    #[test]
    fn stub_has_no_foreground_window() {
        assert_eq!(StubPlatform.foreground_window(), Foreground::default());
    }
}
