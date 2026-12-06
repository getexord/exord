use regex::Regex;
use std::sync::OnceLock;

/// Local heuristics computed in <1ms before calling the LLM to guide complexity adaptation.
#[derive(Debug, Clone, PartialEq)]
pub struct LocalSignals {
    pub prompt_words: usize,
    pub names_path_or_symbol: bool,
    pub has_error_text: bool,
    pub matched_files: usize,
    pub top_file_share: f32,
    pub fast_check_known: Option<String>,
}

static PATH_OR_EXT_REGEX: OnceLock<Regex> = OnceLock::new();
static CODE_SYMBOL_REGEX: OnceLock<Regex> = OnceLock::new();
static ERROR_MARKER_REGEX: OnceLock<Regex> = OnceLock::new();

fn get_path_or_ext_regex() -> &'static Regex {
    PATH_OR_EXT_REGEX.get_or_init(|| {
        Regex::new(r"(?i)\b[a-zA-Z0-9_\-\./\\]+\.(?:rs|ts|tsx|js|jsx|py|go|java|c|cpp|h|hpp|cs|rb|php|swift|kt|toml|json|yaml|yml|md|css|scss|html|sql|sh|bat|ps1|lock)\b|[a-zA-Z0-9_-]+[/\\][a-zA-Z0-9_.-]+")
            .expect("valid regex")
    })
}

fn get_code_symbol_regex() -> &'static Regex {
    CODE_SYMBOL_REGEX.get_or_init(|| {
        Regex::new(r"\b[a-zA-Z_][a-zA-Z0-9_]*(?:::[a-zA-Z_][a-zA-Z0-9_]*)+\b|\b[a-z0-9]+(?:_[a-z0-9]+)+\b|\b[a-z]+[A-Z][a-zA-Z0-9]*\b|\b[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*\b|`[^`]+`|\b[a-zA-Z_][a-zA-Z0-9_]*\(\)")
            .expect("valid regex")
    })
}

fn get_error_marker_regex() -> &'static Regex {
    ERROR_MARKER_REGEX.get_or_init(|| {
        Regex::new(r"(?i)\b(?:error(?::|\[)|exception|panicked\s+at|at\s+line\s+\d+|exit\s+code\s+\d+|failed|traceback|stack\s*trace|fatal:|syntaxerror|typeerror|runtimeerror|nullpointer|failed\s+with)\b")
            .expect("valid regex")
    })
}

fn clean_command_str(s: &str) -> String {
    let mut cleaned = s.trim();
    cleaned = cleaned.trim_start_matches('*').trim_start_matches(':').trim();
    if cleaned.starts_with('`') && cleaned.ends_with('`') && cleaned.len() >= 2 {
        cleaned = &cleaned[1..cleaned.len() - 1];
    } else {
        cleaned = cleaned.trim_matches('`').trim_matches('"').trim_matches('\'');
    }
    cleaned.trim().to_string()
}

/// Extracts the primary fast check or test/lint command from the project's Start Prompt.
pub fn extract_fast_check(start_prompt: &str) -> Option<String> {
    if start_prompt.trim().is_empty() {
        return None;
    }

    // 1. Prioritize explicit Fast check / Quick check
    for line in start_prompt.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('-') && !trimmed.starts_with('*') {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if lower.contains("fast check") || lower.contains("fast-check") || lower.contains("quick check") {
            if let Some(colon_pos) = trimmed.find(':') {
                let after_colon = &trimmed[colon_pos + 1..];
                let cleaned = clean_command_str(after_colon);
                if !cleaned.is_empty() {
                    return Some(cleaned);
                }
            }
        }
    }

    // 2. Fallback to Check, Typecheck, Test, or Lint
    for line in start_prompt.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('-') && !trimmed.starts_with('*') {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if lower.contains("check:") || lower.contains("typecheck:") || lower.contains("test:") || lower.contains("lint:") {
            if let Some(colon_pos) = trimmed.find(':') {
                let after_colon = &trimmed[colon_pos + 1..];
                let cleaned = clean_command_str(after_colon);
                if !cleaned.is_empty() {
                    return Some(cleaned);
                }
            }
        }
    }

    None
}

/// Computes local lightweight signals in <1ms.
pub fn compute_signals(
    prompt: &str,
    start_prompt: Option<&str>,
    matched_files: usize,
    top_file_share: f32,
) -> LocalSignals {
    let prompt_words = prompt.split_whitespace().count();

    let path_re = get_path_or_ext_regex();
    let sym_re = get_code_symbol_regex();
    let names_path_or_symbol = path_re.is_match(prompt) || sym_re.is_match(prompt);

    let err_re = get_error_marker_regex();
    let has_error_text = err_re.is_match(prompt);

    let fast_check_known = start_prompt.and_then(extract_fast_check);

    LocalSignals {
        prompt_words,
        names_path_or_symbol,
        has_error_text,
        matched_files,
        top_file_share: top_file_share.clamp(0.0, 1.0),
        fast_check_known,
    }
}

impl LocalSignals {
    /// Formats signals into a compact XML block under ~400 characters.
    pub fn to_xml(&self) -> String {
        let mut xml = String::from("<signals>\n");
        xml.push_str(&format!("  <prompt_words>{}</prompt_words>\n", self.prompt_words));
        xml.push_str(&format!(
            "  <names_path_or_symbol>{}</names_path_or_symbol>\n",
            self.names_path_or_symbol
        ));
        xml.push_str(&format!("  <has_error_text>{}</has_error_text>\n", self.has_error_text));
        xml.push_str(&format!("  <matched_files>{}</matched_files>\n", self.matched_files));
        xml.push_str(&format!("  <top_file_share>{:.2}</top_file_share>\n", self.top_file_share));
        if let Some(ref cmd) = self.fast_check_known {
            let escaped = crate::project::retriever::sanitize_xml_body(
                &crate::project::retriever::escape_xml_attr(cmd),
            );
            xml.push_str(&format!("  <fast_check_known>{escaped}</fast_check_known>\n"));
        }
        xml.push_str("</signals>");
        xml
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_signals_with_path_and_symbol() {
        let prompt = "Fix authenticateUser in src/auth.ts";
        let signals = compute_signals(prompt, None, 2, 0.75);

        assert_eq!(signals.prompt_words, 4);
        assert!(signals.names_path_or_symbol);
        assert!(!signals.has_error_text);
        assert_eq!(signals.matched_files, 2);
        assert!((signals.top_file_share - 0.75).abs() < 0.001);
        assert_eq!(signals.fast_check_known, None);
    }

    #[test]
    fn test_compute_signals_with_error_text() {
        let prompt = "Process failed with panicked at 'explicit panic', src/main.rs:42 exit code 101";
        let signals = compute_signals(prompt, None, 1, 1.0);

        assert!(signals.has_error_text);
        assert!(signals.names_path_or_symbol);
    }

    #[test]
    fn test_extract_fast_check_from_start_prompt() {
        let start_prompt = r#"
<!-- EXORD:AUTO:START -->
## Purpose & Stack
- **Primary Goal:** Desktop agent assistant.

## Commands & Verification
- **Dev:** `npm run tauri dev`
- **Fast check:** `cargo check`
- **Test:** `cargo test`
<!-- EXORD:AUTO:END -->
"#;
        let fast_check = extract_fast_check(start_prompt);
        assert_eq!(fast_check, Some("cargo check".to_string()));
    }

    #[test]
    fn test_signals_xml_format_and_budget() {
        let signals = LocalSignals {
            prompt_words: 12,
            names_path_or_symbol: true,
            has_error_text: false,
            matched_files: 3,
            top_file_share: 0.85,
            fast_check_known: Some("cargo check".to_string()),
        };

        let xml = signals.to_xml();
        assert!(xml.starts_with("<signals>\n"));
        assert!(xml.ends_with("</signals>"));
        assert!(xml.contains("<prompt_words>12</prompt_words>"));
        assert!(xml.contains("<fast_check_known>cargo check</fast_check_known>"));
        // Check character budget: under 400 chars
        assert!(xml.chars().count() < 400);
    }
}
