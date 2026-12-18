//! Clipboard access on Linux through `arboard` (X11 and the Wayland data-control
//! protocol, which `tauri-plugin-clipboard-manager` already enables).

use arboard::{Clipboard, GetExtLinux, LinuxClipboardKind, SetExtLinux};
use std::io::Read;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// How long `write_text_and_serve` waits for an immediate failure before it assumes the
/// clipboard owner is serving the text.
const WRITE_SETTLE: Duration = Duration::from_millis(400);
const WL_PASTE_TIMEOUT: Duration = Duration::from_millis(500);
/// A selection larger than this is not a prompt; ignore it.
const MAX_SELECTION_BYTES: usize = 1024 * 1024;

/// Puts `text` into the `CLIPBOARD` selection and keeps serving it from a background
/// thread until another application takes the clipboard over, so the text does not
/// vanish before the user presses `Ctrl+V` (X11 and Wayland clipboards are served by
/// their owner process). The write carries the `x-kde-passwordManagerHint` MIME type so
/// clipboard managers that honor it skip the entry.
pub fn write_text_and_serve(text: String) -> Result<(), String> {
    let (tx, rx) = mpsc::channel::<Result<(), String>>();
    std::thread::Builder::new()
        .name("exord-clipboard-owner".to_string())
        .spawn(move || {
            let mut clipboard = match Clipboard::new() {
                Ok(c) => c,
                Err(e) => {
                    let _ = tx.send(Err(format!("Failed to open the clipboard: {e}")));
                    return;
                }
            };
            // `wait()` blocks until the clipboard is overwritten elsewhere.
            let result = clipboard
                .set()
                .clipboard(LinuxClipboardKind::Clipboard)
                .exclude_from_history()
                .wait()
                .text(text)
                .map_err(|e| format!("Failed to copy prompt to clipboard: {e}"));
            let _ = tx.send(result);
        })
        .map_err(|e| format!("Failed to start the clipboard thread: {e}"))?;

    match rx.recv_timeout(WRITE_SETTLE) {
        Ok(result) => result,
        // Still serving the data: the write worked.
        Err(mpsc::RecvTimeoutError::Timeout) => Ok(()),
        Err(mpsc::RecvTimeoutError::Disconnected) => {
            Err("The clipboard thread stopped unexpectedly".to_string())
        }
    }
}

/// Reads the `PRIMARY` selection (the text the user has highlighted). Returns `None` when
/// the compositor does not expose it, access is denied or the selection is empty.
pub fn read_primary_selection() -> Option<String> {
    let via_arboard = Clipboard::new().ok().and_then(|mut c| {
        c.get()
            .clipboard(LinuxClipboardKind::Primary)
            .text()
            .ok()
    });
    let text = non_blank(via_arboard).or_else(read_primary_with_wl_paste);
    text.filter(|t| t.len() <= MAX_SELECTION_BYTES)
}

fn non_blank(text: Option<String>) -> Option<String> {
    text.filter(|t| !t.trim().is_empty())
}

/// Fallback for compositors where the data-control protocol is missing but `wl-paste`
/// can still read the selection. Bounded by a timeout so a hung tool cannot block capture.
fn read_primary_with_wl_paste() -> Option<String> {
    std::env::var_os("WAYLAND_DISPLAY")?;
    let mut child = Command::new("wl-paste")
        .args(["--primary", "--no-newline"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout
            .by_ref()
            .take(MAX_SELECTION_BYTES as u64 + 1)
            .read_to_end(&mut buf);
        buf
    });

    let deadline = Instant::now() + WL_PASTE_TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(10)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let bytes = reader.join().ok()?;
    if !status?.success() {
        return None;
    }
    non_blank(String::from_utf8(bytes).ok())
}
