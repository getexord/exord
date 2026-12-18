//! Platform abstraction.
//!
//! Everything that touches the OS windowing system, input simulation or the native
//! clipboard goes through the [`Platform`] trait. `windows` holds the Win32 code that
//! shipped in `v0.1.1`; `stub` is the explicit "nothing supported" implementation used
//! until a platform gets its own module. Stub results are explicit
//! (`CaptureMethod::None`, `PasteOutcome::ManualPasteRequired`), never a silent `Ok(())`.

use serde::Serialize;
use tauri::{AppHandle, WebviewWindow};

pub mod session;
pub mod stub;
#[cfg(windows)]
pub mod windows;
#[cfg(target_os = "linux")]
pub mod linux;

pub use session::{apply_gpu_workarounds as apply_linux_gpu_workarounds, GlobalHotkey, SessionType};

#[cfg(windows)]
pub type Current = windows::WindowsPlatform;
#[cfg(target_os = "linux")]
pub type Current = linux::LinuxPlatform;
#[cfg(not(any(windows, target_os = "linux")))]
pub type Current = stub::StubPlatform;

/// The implementation for the platform this binary was built for.
pub fn current() -> Current {
    Current::default()
}

/// The window the user was working in when the hotkey fired. `id` is an opaque,
/// platform-defined window identifier (an `HWND` on Windows).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Target {
    pub id: isize,
}

/// What `foreground_window` could learn about the active window. Either part can be
/// missing (for example no foreground window, or a process we may not query).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Foreground {
    pub target: Option<Target>,
    pub process: Option<String>,
}

/// How the selected text of another application is obtained.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CaptureMethod {
    /// Simulated copy shortcut, with the previous clipboard restored afterwards.
    SimulatedCopy,
    /// The X11 / Wayland `PRIMARY` selection is read (best effort): nothing is simulated
    /// and the regular clipboard is not touched.
    PrimarySelection,
    /// No automatic capture: the popup opens without a captured prompt.
    None,
}

/// How the result is delivered into the target application.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PasteMethod {
    /// Simulated paste shortcut into the restored target window.
    SimulatedPaste,
    /// The text stays in the clipboard and the user pastes it.
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PasteOutcome {
    Pasted,
    ManualPasteRequired,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CaptureOutcome {
    pub method: CaptureMethod,
    pub text: Option<String>,
}

/// What the current platform can do. Sent to the frontend by `get_capabilities`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Capabilities {
    pub platform: &'static str,
    pub session: SessionType,
    pub global_hotkey: GlobalHotkey,
    /// The app may update itself (`false` for Linux installs outside an AppImage).
    pub self_update: bool,
    pub capture: CaptureMethod,
    pub paste: PasteMethod,
    /// Clipboard writes can be kept out of OS clipboard history and cloud sync.
    pub clipboard_exclusion: bool,
    /// The active window (and its process) can be identified and focus restored.
    pub active_window: bool,
    /// The popup can be placed next to the cursor.
    pub popup_at_cursor: bool,
}

#[allow(async_fn_in_trait)]
pub trait Platform: Default {
    /// Opaque clipboard backup taken before the app overwrites the clipboard.
    type Snapshot: Send;

    fn capabilities(&self) -> Capabilities;

    fn foreground_window(&self) -> Foreground;
    /// The [`Target`] of one of our own windows, to recognise it as the foreground window.
    fn window_target(&self, window: &WebviewWindow) -> Option<Target>;
    fn position_popup_near_cursor(&self, window: &WebviewWindow);
    fn open_url(&self, url: &str) -> Result<(), String>;

    fn restore_target_focus(&self, target: &Target) -> bool;
    fn is_target_foreground(&self, target: &Target) -> bool;
    fn simulate_paste(&self, is_terminal: bool) -> PasteOutcome;

    async fn capture_selected_text(&self, app: &AppHandle) -> CaptureOutcome;
    async fn write_clipboard_text(&self, app: &AppHandle, text: &str) -> Result<(), String>;
    async fn backup_clipboard(&self, app: &AppHandle) -> Self::Snapshot;
    async fn restore_clipboard(
        &self,
        app: &AppHandle,
        snapshot: Self::Snapshot,
    ) -> Result<(), String>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capabilities_serialize_with_snake_case_values() {
        let json = serde_json::to_value(Capabilities {
            platform: "linux",
            session: SessionType::Wayland,
            global_hotkey: GlobalHotkey::CliOnly,
            self_update: false,
            capture: CaptureMethod::None,
            paste: PasteMethod::None,
            clipboard_exclusion: false,
            active_window: false,
            popup_at_cursor: false,
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "platform": "linux",
                "session": "wayland",
                "global_hotkey": "cli_only",
                "self_update": false,
                "capture": "none",
                "paste": "none",
                "clipboard_exclusion": false,
                "active_window": false,
                "popup_at_cursor": false
            })
        );
        assert_eq!(
            serde_json::to_value(CaptureMethod::SimulatedCopy).unwrap(),
            serde_json::json!("simulated_copy")
        );
        assert_eq!(
            serde_json::to_value(CaptureMethod::PrimarySelection).unwrap(),
            serde_json::json!("primary_selection")
        );
        assert_eq!(
            serde_json::to_value(GlobalHotkey::Portal).unwrap(),
            serde_json::json!("portal")
        );
        assert_eq!(
            serde_json::to_value(PasteOutcome::ManualPasteRequired).unwrap(),
            serde_json::json!("manual_paste_required")
        );
    }

    #[test]
    fn foreground_default_has_no_target_and_no_process() {
        let fg = Foreground::default();
        assert!(fg.target.is_none() && fg.process.is_none());
    }

    #[test]
    fn current_platform_reports_a_known_name() {
        let name = current().capabilities().platform;
        assert!(["windows", "linux", "macos", "other"].contains(&name));
    }
}
