//! Clipboard-related helpers that do not depend on the operating system.
//! Everything native lives behind `crate::platform::Platform`.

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminal_process_matches_known_terminals_case_insensitively() {
        for name in [
            "WindowsTerminal.exe",
            "cmd.exe",
            "powershell.exe",
            "pwsh.exe",
            "wezterm-gui.exe",
            "alacritty.exe",
            "kitty.exe",
            "Hyper.exe",
            "ConEmu64.exe",
            "mintty.exe",
            "POWERSHELL.EXE",
        ] {
            assert!(is_terminal_process(Some(name)), "{name} should be a terminal");
        }
    }

    #[test]
    fn terminal_process_rejects_other_apps_and_missing_names() {
        for name in ["Code.exe", "chrome.exe", "notepad.exe", "explorer.exe", ""] {
            assert!(!is_terminal_process(Some(name)), "{name} should not be a terminal");
        }
        assert!(!is_terminal_process(None));
    }

    #[test]
    fn terminal_process_matches_substrings_not_only_exact_names() {
        // Characterization: matching is `contains`, so a lookalike name also matches.
        assert!(is_terminal_process(Some("my-hyperlink-viewer.exe")));
        assert!(is_terminal_process(Some("cmd.exe.bak")));
    }
}
