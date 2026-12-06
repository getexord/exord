use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

#[cfg(windows)]
pub fn release_all_modifiers() {
    use std::mem::size_of;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LMENU,
        VK_LSHIFT, VK_LWIN, VK_MENU, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_SHIFT,
    };

    let make_key_up = |vk: u16| -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    };

    let mut inputs = [
        make_key_up(VK_SHIFT),
        make_key_up(VK_LSHIFT),
        make_key_up(VK_RSHIFT),
        make_key_up(VK_MENU),
        make_key_up(VK_LMENU),
        make_key_up(VK_RMENU),
        make_key_up(VK_LWIN),
        make_key_up(VK_RWIN),
    ];

    unsafe {
        SendInput(
            inputs.len() as u32,
            inputs.as_mut_ptr(),
            size_of::<INPUT>() as i32,
        );
    }
}

#[cfg(not(windows))]
pub fn release_all_modifiers() {}

#[cfg(windows)]
pub fn get_clipboard_sequence_number() -> u32 {
    use windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber;
    unsafe { GetClipboardSequenceNumber() }
}

#[cfg(not(windows))]
pub fn get_clipboard_sequence_number() -> u32 {
    0
}

#[cfg(windows)]
pub fn simulate_copy() {
    use std::mem::size_of;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL,
        VK_LCONTROL, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_MENU, VK_RCONTROL, VK_RMENU, VK_RSHIFT,
        VK_RWIN, VK_SHIFT,
    };

    const VK_C_KEY: u16 = 0x43; // 'C' key

    let make_key = |vk: u16, key_up: bool| -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if key_up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    };

    release_all_modifiers();

    let mut inputs = [
        make_key(VK_CONTROL, false),
        make_key(VK_C_KEY, false),
        make_key(VK_C_KEY, true),
        make_key(VK_CONTROL, true),
    ];

    unsafe {
        SendInput(
            inputs.len() as u32,
            inputs.as_mut_ptr(),
            size_of::<INPUT>() as i32,
        );

        let mut cleanup = [
            make_key(VK_CONTROL, true),
            make_key(VK_LCONTROL, true),
            make_key(VK_RCONTROL, true),
            make_key(VK_SHIFT, true),
            make_key(VK_LSHIFT, true),
            make_key(VK_RSHIFT, true),
            make_key(VK_MENU, true),
            make_key(VK_LMENU, true),
            make_key(VK_RMENU, true),
            make_key(VK_LWIN, true),
            make_key(VK_RWIN, true),
            make_key(VK_C_KEY, true),
        ];

        SendInput(
            cleanup.len() as u32,
            cleanup.as_mut_ptr(),
            size_of::<INPUT>() as i32,
        );
    }
}

#[cfg(not(windows))]
pub fn simulate_copy() {}

#[cfg(windows)]
pub fn get_foreground_window_info() -> (Option<isize>, Option<String>) {
    use windows_sys::Win32::Foundation::{CloseHandle, MAX_PATH};
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return (None, None);
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return (Some(hwnd as isize), None);
        }

        let process_handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process_handle.is_null() {
            return (Some(hwnd as isize), None);
        }

        let mut path_buf = [0u16; MAX_PATH as usize];
        let mut size = path_buf.len() as u32;
        let mut exe_name = None;

        if QueryFullProcessImageNameW(process_handle, 0, path_buf.as_mut_ptr(), &mut size) != 0 {
            let full_path = String::from_utf16_lossy(&path_buf[..size as usize]);
            if let Some(file_name) = std::path::Path::new(&full_path).file_name() {
                exe_name = Some(file_name.to_string_lossy().to_string());
            }
        }

        CloseHandle(process_handle);
        (Some(hwnd as isize), exe_name)
    }
}

#[cfg(not(windows))]
pub fn get_foreground_window_info() -> (Option<isize>, Option<String>) {
    (None, None)
}

pub fn is_terminal_process(exe_name: Option<&str>) -> bool {
    if let Some(name) = exe_name {
        let lower = name.to_lowercase();
        lower.contains("windowsterminal")
            || lower.contains("cmd.exe")
            || lower.contains("powershell")
            || lower.contains("pwsh")
            || lower.contains("wezterm")
            || lower.contains("alacritty")
            || lower.contains("kitty")
            || lower.contains("hyper")
            || lower.contains("conemu")
            || lower.contains("mintty")
    } else {
        false
    }
}

#[cfg(windows)]
pub fn restore_target_focus(hwnd: isize) -> bool {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
    };

    unsafe {
        let target_hwnd = hwnd as HWND;
        if target_hwnd.is_null() {
            return false;
        }

        let current_foreground = GetForegroundWindow();
        if current_foreground == target_hwnd {
            return true;
        }

        let current_thread = GetCurrentThreadId();
        let target_thread = GetWindowThreadProcessId(target_hwnd, std::ptr::null_mut());

        // Try direct SetForegroundWindow first
        if SetForegroundWindow(target_hwnd) != 0 {
            return true;
        }

        // Fallback: AttachThreadInput to bypass Windows foreground lock
        if target_thread != 0 && current_thread != target_thread {
            AttachThreadInput(current_thread, target_thread, 1);
            let success = SetForegroundWindow(target_hwnd);
            AttachThreadInput(current_thread, target_thread, 0);
            return success != 0;
        }

        false
    }
}

#[cfg(not(windows))]
pub fn restore_target_focus(_hwnd: isize) -> bool {
    false
}

#[cfg(windows)]
pub fn is_target_foreground(hwnd: isize) -> bool {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    unsafe {
        let current = GetForegroundWindow();
        current == (hwnd as HWND)
    }
}

#[cfg(not(windows))]
pub fn is_target_foreground(_hwnd: isize) -> bool {
    true
}

#[cfg(windows)]
pub fn simulate_paste(is_terminal: bool) {
    use std::mem::size_of;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL,
        VK_SHIFT,
    };

    const VK_V_KEY: u16 = 0x56;

    let make_key = |vk: u16, key_up: bool| -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if key_up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    };

    let mut inputs = if is_terminal {
        vec![
            make_key(VK_CONTROL, false),
            make_key(VK_SHIFT, false),
            make_key(VK_V_KEY, false),
            make_key(VK_V_KEY, true),
            make_key(VK_SHIFT, true),
            make_key(VK_CONTROL, true),
        ]
    } else {
        vec![
            make_key(VK_CONTROL, false),
            make_key(VK_V_KEY, false),
            make_key(VK_V_KEY, true),
            make_key(VK_CONTROL, true),
        ]
    };

    unsafe {
        SendInput(
            inputs.len() as u32,
            inputs.as_mut_ptr(),
            size_of::<INPUT>() as i32,
        );

        // Ensure all modifier keys are completely released
        let mut cleanup = [
            make_key(VK_CONTROL, true),
            make_key(VK_SHIFT, true),
            make_key(VK_V_KEY, true),
        ];
        SendInput(
            cleanup.len() as u32,
            cleanup.as_mut_ptr(),
            size_of::<INPUT>() as i32,
        );
    }
}

#[cfg(not(windows))]
pub fn simulate_paste(_is_terminal: bool) {}

/// Explicitly clears the Windows clipboard asynchronously without blocking Tokio workers.
#[cfg(windows)]
async fn open_clipboard_async() -> Result<(), String> {
    use windows_sys::Win32::System::DataExchange::OpenClipboard;

    for _ in 0..10 {
        let opened = unsafe { OpenClipboard(std::ptr::null_mut()) != 0 };
        if opened {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    }

    Err("Failed to open Windows clipboard".to_string())
}

#[cfg(windows)]
unsafe fn alloc_and_set_clipboard_bytes(format: u32, bytes: &[u8]) -> Result<(), String> {
    use windows_sys::Win32::Foundation::{GlobalFree, HANDLE};
    use windows_sys::Win32::System::DataExchange::SetClipboardData;
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    let h_mem = GlobalAlloc(GMEM_MOVEABLE, bytes.len());
    if h_mem.is_null() {
        return Err("GlobalAlloc failed while writing to clipboard".to_string());
    }

    let ptr = GlobalLock(h_mem) as *mut u8;
    if ptr.is_null() {
        GlobalFree(h_mem);
        return Err("GlobalLock failed while writing to clipboard".to_string());
    }

    std::ptr::copy_nonoverlapping(bytes.as_ptr(), ptr, bytes.len());
    GlobalUnlock(h_mem);

    if SetClipboardData(format, h_mem as HANDLE).is_null() {
        GlobalFree(h_mem);
        return Err("SetClipboardData failed while writing to clipboard".to_string());
    }

    Ok(())
}

#[cfg(windows)]
unsafe fn reg_clipboard_format(name: &str) -> u32 {
    use windows_sys::Win32::System::DataExchange::RegisterClipboardFormatW;
    let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    RegisterClipboardFormatW(wide.as_ptr())
}

#[cfg(windows)]
unsafe fn write_exclusion_formats() {
    let zero_dword = 0u32.to_ne_bytes();
    let one_dword = 1u32.to_ne_bytes();

    // Exclude from Windows Clipboard History (Win+V)
    let fmt_history = reg_clipboard_format("CanIncludeInClipboardHistory");
    if fmt_history != 0 {
        let _ = alloc_and_set_clipboard_bytes(fmt_history, &zero_dword);
    }

    // Exclude from Windows Cloud Clipboard sync
    let fmt_cloud = reg_clipboard_format("CanUploadToCloudClipboard");
    if fmt_cloud != 0 {
        let _ = alloc_and_set_clipboard_bytes(fmt_cloud, &zero_dword);
    }

    // Exclude from clipboard monitor processing
    let fmt_exclude = reg_clipboard_format("ExcludeClipboardContentFromMonitorProcessing");
    if fmt_exclude != 0 {
        let _ = alloc_and_set_clipboard_bytes(fmt_exclude, &one_dword);
    }
}

#[cfg(windows)]
#[derive(Debug)]
enum ClipboardBackup {
    Empty,
    Snapshot(Vec<(u32, Vec<u8>)>),
    ProtectedNonText,
}

#[cfg(windows)]
fn is_snapshotable_registered_name(name: &str) -> bool {
    matches!(
        name,
        "HTML Format"
            | "Rich Text Format"
            | "Csv"
            | "UniformResourceLocator"
            | "UniformResourceLocatorW"
            | "Preferred DropEffect"
            | "Shell IDList Array"
            | "text/html"
            | "text/plain"
    )
}

#[cfg(windows)]
async fn snapshot_clipboard_async() -> ClipboardBackup {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, CountClipboardFormats, EnumClipboardFormats, GetClipboardData,
        GetClipboardFormatNameW, IsClipboardFormatAvailable,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    const CF_TEXT: u32 = 1;
    const CF_BITMAP: u32 = 2;
    const CF_OEMTEXT: u32 = 7;
    const CF_DIB: u32 = 8;
    const CF_PALETTE: u32 = 9;
    const CF_UNICODETEXT: u32 = 13;
    const CF_HDROP: u32 = 15;
    const CF_LOCALE: u32 = 16;
    const CF_DIBV5: u32 = 17;

    if open_clipboard_async().await.is_err() {
        return ClipboardBackup::ProtectedNonText;
    }

    unsafe {
        let total_formats = CountClipboardFormats();
        if total_formats <= 0 {
            CloseClipboard();
            return ClipboardBackup::Empty;
        }

        let has_dib = IsClipboardFormatAvailable(CF_DIB) != 0
            || IsClipboardFormatAvailable(CF_DIBV5) != 0;
        let has_unicode_text = IsClipboardFormatAvailable(CF_UNICODETEXT) != 0;

        let fmt_history = reg_clipboard_format("CanIncludeInClipboardHistory");
        let fmt_cloud = reg_clipboard_format("CanUploadToCloudClipboard");
        let fmt_exclude = reg_clipboard_format("ExcludeClipboardContentFromMonitorProcessing");

        let mut captured: Vec<(u32, Vec<u8>)> = Vec::new();
        let mut has_unrestorable_non_text = false;
        let mut fmt = EnumClipboardFormats(0);

        while fmt != 0 {
            if fmt == fmt_history || fmt == fmt_cloud || fmt == fmt_exclude {
                fmt = EnumClipboardFormats(fmt);
                continue;
            }

            // Windows synthesizes CF_BITMAP / CF_PALETTE from CF_DIB/CF_DIBV5 and
            // CF_TEXT / CF_OEMTEXT / CF_LOCALE from CF_UNICODETEXT.
            if (fmt == CF_BITMAP || fmt == CF_PALETTE) && has_dib {
                fmt = EnumClipboardFormats(fmt);
                continue;
            }

            let allow_hglobal_copy = if matches!(
                fmt,
                CF_TEXT | CF_OEMTEXT | CF_DIB | CF_UNICODETEXT | CF_HDROP | CF_LOCALE | CF_DIBV5
            ) {
                true
            } else if fmt >= 0xC000 {
                let mut name_buf = [0u16; 256];
                let len = GetClipboardFormatNameW(fmt, name_buf.as_mut_ptr(), name_buf.len() as i32);
                if len > 0 {
                    let name = String::from_utf16_lossy(&name_buf[..len as usize]);
                    is_snapshotable_registered_name(&name)
                } else {
                    false
                }
            } else {
                // Non-HGLOBAL / GDI / OLE format (e.g. CF_ENHMETAFILE, raw CF_BITMAP without DIB)
                if !has_unicode_text {
                    has_unrestorable_non_text = true;
                }
                false
            };

            if allow_hglobal_copy {
                let handle = GetClipboardData(fmt);
                if handle.is_null() {
                    if !has_unicode_text {
                        has_unrestorable_non_text = true;
                    }
                } else {
                    let size = GlobalSize(handle as *mut core::ffi::c_void);
                    // Guard against absurd/corrupt handle sizes (> 64 MB)
                    if size > 0 && size <= 64 * 1024 * 1024 {
                        let ptr = GlobalLock(handle as *mut core::ffi::c_void) as *const u8;
                        if !ptr.is_null() {
                            let data = std::slice::from_raw_parts(ptr, size).to_vec();
                            GlobalUnlock(handle as *mut core::ffi::c_void);
                            captured.push((fmt, data));
                        } else if !has_unicode_text {
                            has_unrestorable_non_text = true;
                        }
                    }
                }
            }

            fmt = EnumClipboardFormats(fmt);
        }

        CloseClipboard();

        if has_unrestorable_non_text || (captured.is_empty() && total_formats > 0) {
            ClipboardBackup::ProtectedNonText
        } else if captured.is_empty() {
            ClipboardBackup::Empty
        } else {
            ClipboardBackup::Snapshot(captured)
        }
    }
}

#[cfg(windows)]
async fn restore_clipboard_backup_async(backup: ClipboardBackup) -> Result<(), String> {
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard};

    match backup {
        ClipboardBackup::ProtectedNonText => Ok(()),
        ClipboardBackup::Empty => clear_clipboard_async().await,
        ClipboardBackup::Snapshot(items) => {
            open_clipboard_async().await?;
            unsafe {
                if EmptyClipboard() == 0 {
                    CloseClipboard();
                    return Err("Failed to empty Windows clipboard".to_string());
                }
                for (fmt, bytes) in items {
                    let _ = alloc_and_set_clipboard_bytes(fmt, &bytes);
                }
                write_exclusion_formats();
                CloseClipboard();
            }
            Ok(())
        }
    }
}

/// Captures currently selected text via simulated Ctrl+C while backing up and restoring
/// the user's prior clipboard content (excluded from Windows Clipboard History / Cloud sync).
pub async fn capture_selected_text(app: &AppHandle) -> Option<String> {
    let clipboard = app.clipboard();

    #[cfg(windows)]
    let backup = {
        let snap = snapshot_clipboard_async().await;
        if matches!(snap, ClipboardBackup::ProtectedNonText) {
            // Abort cleanly rather than destroying unrestorable images/files/OLE objects.
            return None;
        }
        snap
    };

    #[cfg(not(windows))]
    let prior_text = clipboard.read_text().ok();

    #[cfg(windows)]
    {
        if clear_clipboard_async().await.is_err() {
            let _ = restore_clipboard_backup_async(backup).await;
            return None;
        }
    }
    #[cfg(not(windows))]
    {
        let _ = clipboard.clear();
    }

    tokio::time::sleep(Duration::from_millis(15)).await;

    let seq_before = get_clipboard_sequence_number();

    release_all_modifiers();
    tokio::time::sleep(Duration::from_millis(15)).await;

    simulate_copy();
    tokio::time::sleep(Duration::from_millis(70)).await;

    #[cfg(windows)]
    let mut seq_after = get_clipboard_sequence_number();
    #[cfg(windows)]
    if seq_after == seq_before {
        tokio::time::sleep(Duration::from_millis(40)).await;
        seq_after = get_clipboard_sequence_number();
    }

    let captured_text;
    #[cfg(windows)]
    {
        if seq_after != seq_before {
            captured_text = clipboard.read_text().ok().filter(|s| !s.trim().is_empty());
        } else {
            captured_text = None;
        }
    }
    #[cfg(not(windows))]
    {
        captured_text = clipboard.read_text().ok().filter(|s| !s.trim().is_empty());
    }

    #[cfg(windows)]
    {
        let _ = restore_clipboard_backup_async(backup).await;
    }

    #[cfg(not(windows))]
    {
        if let Some(ref prev) = prior_text {
            let _ = clipboard.write_text(prev.clone());
        } else {
            let _ = clipboard.clear();
        }
    }

    captured_text
}

/// Explicitly clears the Windows clipboard asynchronously
#[cfg(windows)]
pub async fn clear_clipboard_async() -> Result<(), String> {
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard};

    open_clipboard_async().await?;
    unsafe {
        EmptyClipboard();
        CloseClipboard();
    }
    Ok(())
}

#[cfg(not(windows))]
pub async fn clear_clipboard_async() -> Result<(), String> {
    Ok(())
}

/// Writes text to the Windows system clipboard with formats that exclude it
/// from Windows Clipboard History (`Win+V`), Cloud Clipboard sync, and clipboard monitors.
#[cfg(windows)]
pub async fn write_text_with_exclusion_async(text: &str) -> Result<(), String> {
    use std::mem::size_of;
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard};

    const CF_UNICODETEXT: u32 = 13;

    let utf16: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = unsafe {
        std::slice::from_raw_parts(utf16.as_ptr() as *const u8, utf16.len() * size_of::<u16>())
    };

    open_clipboard_async().await?;

    unsafe {
        if EmptyClipboard() == 0 {
            CloseClipboard();
            return Err("Failed to empty Windows clipboard".to_string());
        }

        let res = alloc_and_set_clipboard_bytes(CF_UNICODETEXT, bytes);
        if res.is_ok() {
            write_exclusion_formats();
        }
        CloseClipboard();
        res
    }
}

#[cfg(not(windows))]
pub async fn write_text_with_exclusion_async(_text: &str) -> Result<(), String> {
    Ok(())
}

/// Captures a backup handle for restore after `apply_sharpened_text` paste.
#[cfg(windows)]
pub async fn backup_clipboard_for_paste() -> ClipboardSnapshotHandle {
    ClipboardSnapshotHandle(snapshot_clipboard_async().await)
}

#[cfg(not(windows))]
pub async fn backup_clipboard_for_paste() -> ClipboardSnapshotHandle {
    ClipboardSnapshotHandle(())
}

#[cfg(windows)]
pub struct ClipboardSnapshotHandle(ClipboardBackup);

#[cfg(not(windows))]
pub struct ClipboardSnapshotHandle(());

#[cfg(windows)]
pub async fn restore_clipboard_after_paste(
    _app: &AppHandle,
    handle: ClipboardSnapshotHandle,
) -> Result<(), String> {
    restore_clipboard_backup_async(handle.0).await
}

#[cfg(not(windows))]
pub async fn restore_clipboard_after_paste(
    _app: &AppHandle,
    _handle: ClipboardSnapshotHandle,
) -> Result<(), String> {
    Ok(())
}
