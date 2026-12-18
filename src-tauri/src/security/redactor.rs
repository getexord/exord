use regex::{Captures, Regex};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::OnceLock;
use zeroize::Zeroize;

/// Summary of masked items returned with the response. Never contains raw secret text.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct RedactionSummary {
    pub total_masked: usize,
    pub categories: Vec<String>,
}

static PRIVATE_KEY_REGEX: OnceLock<Regex> = OnceLock::new();
static API_KEY_PREFIX_REGEX: OnceLock<Regex> = OnceLock::new();
static JWT_REGEX: OnceLock<Regex> = OnceLock::new();
static BEARER_REGEX: OnceLock<Regex> = OnceLock::new();
static BASIC_AUTH_REGEX: OnceLock<Regex> = OnceLock::new();
static URI_CREDS_REGEX: OnceLock<Regex> = OnceLock::new();
static ASSIGN_QUOTED_SECRET_REGEX: OnceLock<Regex> = OnceLock::new();
static ASSIGN_UNQUOTED_SECRET_REGEX: OnceLock<Regex> = OnceLock::new();
static EMAIL_REGEX: OnceLock<Regex> = OnceLock::new();
static IPV4_REGEX: OnceLock<Regex> = OnceLock::new();
static USER_PATH_WIN_REGEX: OnceLock<Regex> = OnceLock::new();
static USER_PATH_UNIX_REGEX: OnceLock<Regex> = OnceLock::new();
static USER_PATH_LINUX_SYSTEM_REGEX: OnceLock<Regex> = OnceLock::new();
static USER_PATH_LINUX_ROOT_REGEX: OnceLock<Regex> = OnceLock::new();
static USER_PATH_TILDE_SECRET_REGEX: OnceLock<Regex> = OnceLock::new();
static CARD_CANDIDATE_REGEX: OnceLock<Regex> = OnceLock::new();

fn get_private_key_regex() -> &'static Regex {
    PRIVATE_KEY_REGEX.get_or_init(|| {
        Regex::new(
            r"(?s)-----BEGIN (?:[A-Z0-9 ]*PRIVATE KEY[A-Z0-9 ]*|CERTIFICATE)-----.*?-----END (?:[A-Z0-9 ]*PRIVATE KEY[A-Z0-9 ]*|CERTIFICATE)-----",
        )
        .expect("valid regex")
    })
}

fn get_api_key_prefix_regex() -> &'static Regex {
    API_KEY_PREFIX_REGEX.get_or_init(|| {
        Regex::new(r"\b(sk-[a-zA-Z0-9_\-]{20,}|sk-ant-[a-zA-Z0-9_\-]{20,}|ghp_[a-zA-Z0-9]{20,}|gho_[a-zA-Z0-9]{20,}|ghu_[a-zA-Z0-9]{20,}|ghs_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{40,}|AKIA[0-9A-Z]{16}|xox[baprs]-[a-zA-Z0-9_\-]{10,}|(?:sk|rk|pk)_(?:live|test)_[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z-_]{35})\b")
            .expect("valid regex")
    })
}

fn get_jwt_regex() -> &'static Regex {
    JWT_REGEX.get_or_init(|| {
        Regex::new(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")
            .expect("valid regex")
    })
}

fn get_bearer_regex() -> &'static Regex {
    BEARER_REGEX.get_or_init(|| {
        Regex::new(r"(?i)\b(bearer\s+)([A-Za-z0-9_\-\.=+/]{15,})\b").expect("valid regex")
    })
}

fn get_basic_auth_regex() -> &'static Regex {
    BASIC_AUTH_REGEX.get_or_init(|| {
        Regex::new(r"(?i)\b(basic\s+)([A-Za-z0-9+/=_\-]{8,})").expect("valid regex")
    })
}

fn get_uri_creds_regex() -> &'static Regex {
    URI_CREDS_REGEX.get_or_init(|| {
        Regex::new(r#"(?i)\b([a-z][a-z0-9+.-]*://)([^\s:/@"'`<>]+):([^\s/@"'`<>]+)@"#)
            .expect("valid regex")
    })
}

fn get_assign_quoted_secret_regex() -> &'static Regex {
    ASSIGN_QUOTED_SECRET_REGEX.get_or_init(|| {
        Regex::new(
            r#"(?i)(["']?[a-z0-9_.-]*(?:api[_-]?key|secret|token|password|passwd|pwd|auth(?:orization)?|credential|access[_-]?key|private[_-]?key|client[_-]?secret)[a-z0-9_.-]*["']?\s*[:=]\s*)(?:"([^"\r\n]{4,})"|'([^'\r\n]{4,})')"#,
        )
        .expect("valid regex")
    })
}

fn get_assign_unquoted_secret_regex() -> &'static Regex {
    ASSIGN_UNQUOTED_SECRET_REGEX.get_or_init(|| {
        Regex::new(
            r#"(?i)\b([a-z0-9_.-]*(?:api[_-]?key|secret|token|password|passwd|pwd|auth(?:orization)?|credential|access[_-]?key|private[_-]?key|client[_-]?secret)[a-z0-9_.-]*\s*[:=]\s*)([^\s"',;}{)\]\r\n]{8,})"#,
        )
        .expect("valid regex")
    })
}

fn get_email_regex() -> &'static Regex {
    EMAIL_REGEX.get_or_init(|| {
        Regex::new(r"\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b").expect("valid regex")
    })
}

fn get_ipv4_regex() -> &'static Regex {
    IPV4_REGEX.get_or_init(|| {
        Regex::new(r"\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b").expect("valid regex")
    })
}

fn get_user_path_win_regex() -> &'static Regex {
    USER_PATH_WIN_REGEX.get_or_init(|| {
        Regex::new(r#"(?i)\b[a-zA-Z]:(?:\\|/)Users(?:\\|/)[a-zA-Z0-9_. -]+(?:\\[^\s"'\`\(\)\[\]<>:,;]+|/[^\s"'\`\(\)\[\]<>:,;]+)*"#)
            .expect("valid regex")
    })
}

fn get_user_path_unix_regex() -> &'static Regex {
    USER_PATH_UNIX_REGEX.get_or_init(|| {
        Regex::new(r#"(?i)(?:/Users|/home)/[a-zA-Z0-9_. -]+(?:/[^\s"'\`\(\)\[\]<>:,;]+)*"#)
            .expect("valid regex")
    })
}

/// `/var/home/<user>` (immutable distros) and `/run/user/<uid>` (runtime dir with sockets).
/// Must run before the `/home` rule, which would otherwise leave a dangling `/var`.
fn get_user_path_linux_system_regex() -> &'static Regex {
    USER_PATH_LINUX_SYSTEM_REGEX.get_or_init(|| {
        Regex::new(r#"(?i)(?:/var/home|/run/user)/[a-zA-Z0-9_. -]+(?:/[^\s"'\`\(\)\[\]<>:,;]+)*"#)
            .expect("valid regex")
    })
}

/// `/root/...`. The leading group keeps `docs/root/x.md` and similar relative paths intact.
fn get_user_path_linux_root_regex() -> &'static Regex {
    USER_PATH_LINUX_ROOT_REGEX.get_or_init(|| {
        Regex::new(r#"(^|[^A-Za-z0-9_.\-/~])(/root(?:/[^\s"'\`\(\)\[\]<>:,;]+)+)"#)
            .expect("valid regex")
    })
}

/// `~/.config/...`, `~/.ssh/...` and similar: home-relative dot directories that hold
/// credentials and tokens on Linux.
fn get_user_path_tilde_secret_regex() -> &'static Regex {
    USER_PATH_TILDE_SECRET_REGEX.get_or_init(|| {
        Regex::new(
            r#"(^|[^A-Za-z0-9_.\-/~])(~/\.(?:config|ssh|aws|gnupg|kube|docker|npm|netrc|local/share)(?:/[^\s"'\`\(\)\[\]<>:,;]+)*)"#,
        )
        .expect("valid regex")
    })
}

fn get_card_candidate_regex() -> &'static Regex {
    CARD_CANDIDATE_REGEX.get_or_init(|| {
        Regex::new(r"\b(?:\d[ -]?){12,18}\d\b").expect("valid regex")
    })
}

/// Validates a 13–19 digit sequence with the Luhn checksum, rejecting uniform digit runs.
pub fn passes_luhn(digits: &[u8]) -> bool {
    if digits.len() < 13 || digits.len() > 19 {
        return false;
    }
    if digits.iter().all(|&d| d == digits[0]) {
        return false;
    }

    let mut sum: u32 = 0;
    let mut double = false;
    for &d in digits.iter().rev() {
        let mut n = d as u32;
        if double {
            n *= 2;
            if n > 9 {
                n -= 9;
            }
        }
        sum += n;
        double = !double;
    }
    sum.is_multiple_of(10)
}

/// Computes Shannon entropy in bits per character.
pub fn shannon_entropy(s: &str) -> f64 {
    let mut counts: HashMap<char, usize> = HashMap::new();
    let mut total = 0usize;
    for ch in s.chars() {
        *counts.entry(ch).or_insert(0) += 1;
        total += 1;
    }
    if total == 0 {
        return 0.0;
    }
    let len = total as f64;
    counts.values().fold(0.0, |acc, &count| {
        let p = (count as f64) / len;
        acc - p * p.log2()
    })
}

fn is_high_entropy_secret_token(candidate: &str) -> bool {
    const MIN_LEN: usize = 20;
    const MIN_ENTROPY: f64 = 4.3;
    const MIN_HEX_LEN: usize = 32;
    const MIN_HEX_ENTROPY: f64 = 3.3;

    let char_count = candidate.chars().count();
    if char_count < MIN_LEN {
        return false;
    }

    if candidate.contains("--") {
        return false;
    }

    // Dedicated check for 32+ char hexadecimal API keys/secrets (max theoretical entropy = 4.0)
    if char_count >= MIN_HEX_LEN && candidate.chars().all(|c| c.is_ascii_hexdigit()) {
        return shannon_entropy(candidate) >= MIN_HEX_ENTROPY;
    }

    let mut has_upper = false;
    let mut has_lower = false;
    let mut has_digit = false;

    for ch in candidate.chars() {
        if ch.is_ascii_uppercase() {
            has_upper = true;
        } else if ch.is_ascii_lowercase() {
            has_lower = true;
        } else if ch.is_ascii_digit() {
            has_digit = true;
        } else if matches!(ch, '+' | '/' | '=' | '_' | '-') {
            continue;
        } else {
            return false;
        }
    }

    // Require both alphabetic and numeric characters to avoid long code identifiers
    if !(has_digit && (has_upper || has_lower)) {
        return false;
    }

    // Exclude lowercase snake_case code/test identifiers
    if candidate.contains('_') && !has_upper {
        return false;
    }

    // Exclude slash-separated repo/route paths unless formatted like base64
    if candidate.contains('/') {
        if candidate.starts_with('/') || candidate.ends_with('/') {
            return false;
        }
        let looks_like_base64 =
            has_upper && has_lower && has_digit && (candidate.contains('+') || candidate.ends_with('='));
        if !looks_like_base64 {
            return false;
        }
    }

    shannon_entropy(candidate) >= MIN_ENTROPY
}

fn contains_existing_placeholder(val: &str) -> bool {
    const PREFIXES: &[&str] = &[
        "[PRIVATE_KEY_",
        "[API_KEY_",
        "[TOKEN_",
        "[EMAIL_",
        "[IP_",
        "[USER_PATH_",
        "[CARD_",
        "[SECRET_",
        "[MASKED_",
    ];
    PREFIXES.iter().any(|p| val.contains(p))
}

fn replace_with_regex<F>(input: &str, re: &Regex, mut replacer: F) -> String
where
    F: FnMut(&Captures) -> Option<String>,
{
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0usize;
    let mut changed = false;

    for caps in re.captures_iter(input) {
        let Some(m) = caps.get(0) else {
            continue;
        };
        if m.start() < cursor {
            continue;
        }
        if let Some(replacement) = replacer(&caps) {
            out.push_str(&input[cursor..m.start()]);
            out.push_str(&replacement);
            cursor = m.end();
            changed = true;
        }
    }

    if !changed {
        return input.to_string();
    }
    out.push_str(&input[cursor..]);
    out
}

/// Ephemeral in-memory redaction session scoped to a single prompt sharpening turn.
#[derive(Debug, Default)]
pub struct RedactionSession {
    placeholder_to_original: HashMap<String, String>,
    original_to_placeholder: HashMap<String, String>,
    category_counts: HashMap<String, usize>,
    recorded_categories: Vec<String>,
    irreversible: bool,
    irreversible_count: usize,
}

impl Drop for RedactionSession {
    fn drop(&mut self) {
        for (mut k, mut v) in self.placeholder_to_original.drain() {
            k.zeroize();
            v.zeroize();
        }
        for (mut k, mut v) in self.original_to_placeholder.drain() {
            k.zeroize();
            v.zeroize();
        }
    }
}

impl RedactionSession {
    pub fn new() -> Self {
        Self::default()
    }

    /// Creates a one-way redaction session that produces `[MASKED_<CATEGORY>]` tokens
    /// and never retains raw secret values in memory.
    pub fn new_irreversible() -> Self {
        let mut session = Self::default();
        session.irreversible = true;
        session
    }

    fn get_or_create_placeholder(
        &mut self,
        secret: &str,
        category_name: &str,
        prefix: &str,
    ) -> String {
        if self.irreversible {
            self.irreversible_count += 1;
            if !self.recorded_categories.iter().any(|c| c == category_name) {
                self.recorded_categories.push(category_name.to_string());
            }
            return format!("[MASKED_{prefix}]");
        }

        if let Some(existing) = self.original_to_placeholder.get(secret) {
            return existing.clone();
        }

        let count = self.category_counts.entry(prefix.to_string()).or_insert(0);
        *count += 1;
        let placeholder = format!("[{prefix}_{count}]");

        self.placeholder_to_original
            .insert(placeholder.clone(), secret.to_string());
        self.original_to_placeholder
            .insert(secret.to_string(), placeholder.clone());

        if !self.recorded_categories.iter().any(|c| c == category_name) {
            self.recorded_categories.push(category_name.to_string());
        }

        placeholder
    }

    pub fn redact(&mut self, input: &str) -> String {
        let mut text = input.to_string();

        // 1. PEM and PGP private keys and certificates
        let priv_key_re = get_private_key_regex();
        text = replace_with_regex(&text, priv_key_re, |caps| {
            let m = caps.get(0)?.as_str();
            Some(self.get_or_create_placeholder(m, "Private Key", "PRIVATE_KEY"))
        });

        // 2. API keys with known vendor prefixes
        let api_key_re = get_api_key_prefix_regex();
        text = replace_with_regex(&text, api_key_re, |caps| {
            let m = caps.get(0)?.as_str();
            if contains_existing_placeholder(m) {
                return None;
            }
            Some(self.get_or_create_placeholder(m, "API Key", "API_KEY"))
        });

        // 3. JWT tokens
        let jwt_re = get_jwt_regex();
        text = replace_with_regex(&text, jwt_re, |caps| {
            let m = caps.get(0)?.as_str();
            Some(self.get_or_create_placeholder(m, "Token", "TOKEN"))
        });

        // 4. Bearer and Basic auth tokens
        let bearer_re = get_bearer_regex();
        text = replace_with_regex(&text, bearer_re, |caps| {
            let prefix = caps.get(1)?.as_str();
            let token = caps.get(2)?.as_str();
            if contains_existing_placeholder(token) {
                return None;
            }
            let placeholder = self.get_or_create_placeholder(token, "Token", "TOKEN");
            Some(format!("{prefix}{placeholder}"))
        });

        let basic_re = get_basic_auth_regex();
        text = replace_with_regex(&text, basic_re, |caps| {
            let prefix = caps.get(1)?.as_str();
            let token = caps.get(2)?.as_str();
            if contains_existing_placeholder(token) {
                return None;
            }
            let placeholder = self.get_or_create_placeholder(token, "Token", "TOKEN");
            Some(format!("{prefix}{placeholder}"))
        });

        // 5. URI embedded credentials (scheme://user:pass@host)
        let uri_creds_re = get_uri_creds_regex();
        text = replace_with_regex(&text, uri_creds_re, |caps| {
            let scheme = caps.get(1)?.as_str();
            let user = caps.get(2)?.as_str();
            let pass = caps.get(3)?.as_str();
            if contains_existing_placeholder(pass) || contains_existing_placeholder(user) {
                return None;
            }
            let combined = format!("{user}:{pass}");
            let placeholder = self.get_or_create_placeholder(&combined, "Secret", "SECRET");
            Some(format!("{scheme}{placeholder}@"))
        });

        // 6. Key/value secret assignments (quoted JSON/JS/TOML/.env and unquoted .env)
        let assign_quoted_re = get_assign_quoted_secret_regex();
        text = replace_with_regex(&text, assign_quoted_re, |caps| {
            let prefix = caps.get(1)?.as_str();
            let (open_q, val, close_q) = if let Some(v) = caps.get(2) {
                ("\"", v.as_str(), "\"")
            } else {
                ("'", caps.get(3)?.as_str(), "'")
            };

            if contains_existing_placeholder(val)
                || (val.starts_with('[') && val.ends_with(']'))
                || matches!(
                    val.to_ascii_lowercase().as_str(),
                    "true" | "false" | "null" | "undefined" | "none"
                )
            {
                return None;
            }

            let placeholder = self.get_or_create_placeholder(val, "API Key", "API_KEY");
            Some(format!("{prefix}{open_q}{placeholder}{close_q}"))
        });

        let assign_unquoted_re = get_assign_unquoted_secret_regex();
        text = replace_with_regex(&text, assign_unquoted_re, |caps| {
            let prefix = caps.get(1)?.as_str();
            let val = caps.get(2)?.as_str();

            if contains_existing_placeholder(val)
                || (val.starts_with('[') && val.ends_with(']'))
                || val.starts_with('$')
                || val.starts_with("process.env.")
                || val.starts_with("std::env")
                || matches!(
                    val.to_ascii_lowercase().as_str(),
                    "true" | "false" | "null" | "undefined" | "none"
                )
            {
                return None;
            }

            let placeholder = self.get_or_create_placeholder(val, "API Key", "API_KEY");
            Some(format!("{prefix}{placeholder}"))
        });

        // 7. Email addresses (preserving RFC/example dummy domains)
        let email_re = get_email_regex();
        text = replace_with_regex(&text, email_re, |caps| {
            let email = caps.get(0)?.as_str();
            let lower = email.to_lowercase();
            if lower.ends_with("@example.com")
                || lower.ends_with("@example.org")
                || lower.ends_with("@example.net")
                || lower.ends_with("@localhost")
                || lower.ends_with("@test.com")
                || lower.ends_with("@domain.com")
                || lower.contains("noreply@")
            {
                return None;
            }
            Some(self.get_or_create_placeholder(email, "Email", "EMAIL"))
        });

        // 8. Non-loopback IPv4 addresses
        let ipv4_re = get_ipv4_regex();
        text = replace_with_regex(&text, ipv4_re, |caps| {
            let full = caps.get(0)?.as_str();
            let o1: u32 = caps.get(1)?.as_str().parse().ok()?;
            let o2: u32 = caps.get(2)?.as_str().parse().ok()?;
            let o3: u32 = caps.get(3)?.as_str().parse().ok()?;
            let o4: u32 = caps.get(4)?.as_str().parse().ok()?;

            if o1 <= 255 && o2 <= 255 && o3 <= 255 && o4 <= 255 {
                if o1 == 127
                    || (o1 == 0 && o2 == 0 && o3 == 0 && o4 == 0)
                    || (o1 == 255 && o2 == 255 && o3 == 255 && o4 == 255)
                {
                    None
                } else {
                    Some(self.get_or_create_placeholder(full, "IP Address", "IP"))
                }
            } else {
                None
            }
        });

        // 9. Local user profile paths
        let win_path_re = get_user_path_win_regex();
        text = replace_with_regex(&text, win_path_re, |caps| {
            let p = caps.get(0)?.as_str();
            Some(self.get_or_create_placeholder(p, "User Path", "USER_PATH"))
        });

        // Linux-specific locations first, so the generic `/home` rule cannot split them.
        let linux_system_re = get_user_path_linux_system_regex();
        text = replace_with_regex(&text, linux_system_re, |caps| {
            let p = caps.get(0)?.as_str();
            Some(self.get_or_create_placeholder(p, "User Path", "USER_PATH"))
        });

        for re in [get_user_path_linux_root_regex(), get_user_path_tilde_secret_regex()] {
            text = replace_with_regex(&text, re, |caps| {
                let prefix = caps.get(1)?.as_str();
                let p = caps.get(2)?.as_str();
                let placeholder = self.get_or_create_placeholder(p, "User Path", "USER_PATH");
                Some(format!("{prefix}{placeholder}"))
            });
        }

        let unix_path_re = get_user_path_unix_regex();
        text = replace_with_regex(&text, unix_path_re, |caps| {
            let p = caps.get(0)?.as_str();
            Some(self.get_or_create_placeholder(p, "User Path", "USER_PATH"))
        });

        // 10. Payment card numbers (13–19 digits passing Luhn)
        text = self.redact_luhn_cards(&text);

        // 11. Standalone high-entropy & hex tokens
        text = self.redact_high_entropy_tokens(&text);

        text
    }

    fn redact_luhn_cards(&mut self, input: &str) -> String {
        let card_re = get_card_candidate_regex();
        let bytes = input.as_bytes();
        let mut spans: Vec<(usize, usize, String)> = Vec::new();

        for m in card_re.find_iter(input) {
            let start = m.start();
            let end = m.end();
            let raw = m.as_str();

            if start > 0 {
                let prev = bytes[start - 1];
                if prev.is_ascii_alphanumeric() || matches!(prev, b'_' | b'-' | b'.' | b'/' | b'\\') {
                    continue;
                }
            }
            if end < bytes.len() {
                let next = bytes[end];
                if next.is_ascii_alphanumeric() || matches!(next, b'_' | b'-' | b'/' | b'\\') {
                    continue;
                }
                if next == b'.' && end + 1 < bytes.len() && bytes[end + 1].is_ascii_digit() {
                    continue;
                }
            }

            // Reject mixed separators within a single candidate
            if raw.contains(' ') && raw.contains('-') {
                continue;
            }

            let digits: Vec<u8> = raw
                .bytes()
                .filter(|b| b.is_ascii_digit())
                .map(|b| b - b'0')
                .collect();

            if passes_luhn(&digits) {
                spans.push((start, end, raw.to_string()));
            }
        }

        if spans.is_empty() {
            return input.to_string();
        }

        let mut out = String::with_capacity(input.len());
        let mut cursor = 0;
        for (start, end, raw) in spans {
            if start < cursor {
                continue;
            }
            out.push_str(&input[cursor..start]);
            let placeholder = self.get_or_create_placeholder(&raw, "Payment Card", "CARD");
            out.push_str(&placeholder);
            cursor = end;
        }
        out.push_str(&input[cursor..]);
        out
    }

    fn redact_high_entropy_tokens(&mut self, input: &str) -> String {
        let mut spans: Vec<(usize, usize, String)> = Vec::new();
        let bytes = input.as_bytes();
        let mut idx = 0;

        while idx < bytes.len() {
            while idx < bytes.len() && bytes[idx].is_ascii_whitespace() {
                idx += 1;
            }
            if idx >= bytes.len() {
                break;
            }
            let chunk_start = idx;
            while idx < bytes.len() && !bytes[idx].is_ascii_whitespace() {
                idx += 1;
            }
            let chunk_end = idx;
            let raw_chunk = &input[chunk_start..chunk_end];

            // Skip URLs, XML/HTML tags, and bracketed placeholders
            if raw_chunk.contains("://")
                || raw_chunk.starts_with("www.")
                || raw_chunk.starts_with("mailto:")
                || raw_chunk.contains('[')
                || raw_chunk.contains(']')
                || raw_chunk.contains('<')
                || raw_chunk.contains('>')
            {
                continue;
            }

            let trim_delim = |c: char| {
                matches!(
                    c,
                    '"' | '\'' | '`' | '(' | ')' | '{' | '}' | ',' | ';' | ':' | '.'
                )
            };

            let leading_trimmed = raw_chunk.trim_start_matches(trim_delim);
            let lead_bytes = raw_chunk.len() - leading_trimmed.len();
            let trimmed = leading_trimmed.trim_end_matches(trim_delim);
            if trimmed.is_empty() {
                continue;
            }

            let mut tok_start = chunk_start + lead_bytes;
            let mut tok_end = tok_start + trimmed.len();
            let mut candidate = &input[tok_start..tok_end];

            // Unwrap unassigned KEY=VALUE tokens (preserving trailing '=' base64 padding)
            let without_b64_pad = candidate.trim_end_matches('=');
            if let Some(eq_pos) = without_b64_pad.find('=') {
                let lhs = &candidate[..eq_pos];
                if !lhs.is_empty()
                    && lhs
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
                {
                    let rhs_raw = &candidate[eq_pos + 1..];
                    let rhs_lead = rhs_raw.trim_start_matches(['"', '\'', '`']);
                    let rhs_lead_bytes = rhs_raw.len() - rhs_lead.len();
                    let rhs_clean = rhs_lead.trim_end_matches(['"', '\'', '`']);
                    tok_start = tok_start + eq_pos + 1 + rhs_lead_bytes;
                    tok_end = tok_start + rhs_clean.len();
                    candidate = &input[tok_start..tok_end];
                }
            }

            if is_high_entropy_secret_token(candidate) {
                spans.push((tok_start, tok_end, candidate.to_string()));
            }
        }

        if spans.is_empty() {
            return input.to_string();
        }

        let mut out = String::with_capacity(input.len());
        let mut cursor = 0;
        for (start, end, raw) in spans {
            if start < cursor {
                continue;
            }
            out.push_str(&input[cursor..start]);
            let placeholder = self.get_or_create_placeholder(&raw, "Secret", "SECRET");
            out.push_str(&placeholder);
            cursor = end;
        }
        out.push_str(&input[cursor..]);
        out
    }

    /// Rehydrates sharpened output by restoring placeholders (including case/spacing variants).
    pub fn rehydrate(&self, llm_output: &str) -> String {
        if self.placeholder_to_original.is_empty() {
            return llm_output.to_string();
        }

        let mut result = llm_output.to_string();

        for (placeholder, original) in &self.placeholder_to_original {
            result = result.replace(placeholder, original);

            let lower = placeholder.to_lowercase();
            result = result.replace(&lower, original);

            if placeholder.len() > 2 {
                let inner = &placeholder[1..placeholder.len() - 1];
                let spaced = format!("[ {inner} ]");
                result = result.replace(&spaced, original);
                let spaced_lower = format!("[ {} ]", inner.to_lowercase());
                result = result.replace(&spaced_lower, original);
            }
        }

        result
    }

    pub fn summary(&self) -> RedactionSummary {
        RedactionSummary {
            total_masked: if self.irreversible {
                self.irreversible_count
            } else {
                self.placeholder_to_original.len()
            },
            categories: self.recorded_categories.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_deterministic_placeholder_mapping_and_roundtrip() {
        let mut session = RedactionSession::new();

        let prompt = "Connect with sk-proj-1234567890abcdef123456 and email admin@corp.net. Send another request with sk-proj-1234567890abcdef123456 to 192.168.1.10.";
        let redacted = session.redact(prompt);

        assert!(redacted.contains("[API_KEY_1]"));
        assert!(!redacted.contains("[API_KEY_2]"));
        assert!(!redacted.contains("sk-proj-1234567890abcdef123456"));
        assert!(redacted.contains("[EMAIL_1]"));
        assert!(!redacted.contains("admin@corp.net"));
        assert!(redacted.contains("[IP_1]"));
        assert!(!redacted.contains("192.168.1.10"));

        let summary = session.summary();
        assert_eq!(summary.total_masked, 3);
        assert_eq!(summary.categories, vec!["API Key", "Email", "IP Address"]);

        let llm_rewrite = "Please authenticate via `[API_KEY_1]` and dispatch the payload to [EMAIL_1] hosted at [IP_1].";
        let rehydrated = session.rehydrate(llm_rewrite);

        assert_eq!(
            rehydrated,
            "Please authenticate via `sk-proj-1234567890abcdef123456` and dispatch the payload to admin@corp.net hosted at 192.168.1.10."
        );
    }

    #[test]
    fn test_preservation_of_loopback_and_relative_paths() {
        let mut session = RedactionSession::new();

        let input = "Listen on 127.0.0.1:8080 and 0.0.0.0. Check src/export/mod.rs and Cargo.toml. But read C:\\Users\\Alice\\config.toml.";
        let redacted = session.redact(input);

        assert!(redacted.contains("127.0.0.1:8080"));
        assert!(redacted.contains("0.0.0.0"));
        assert!(redacted.contains("src/export/mod.rs"));
        assert!(redacted.contains("Cargo.toml"));
        assert!(redacted.contains("[USER_PATH_1]"));
        assert!(!redacted.contains("C:\\Users\\Alice\\config.toml"));

        let rehydrated = session.rehydrate(&redacted);
        assert_eq!(rehydrated, input);
    }

    #[test]
    fn test_linux_user_paths_are_masked_and_roundtrip() {
        let mut session = RedactionSession::new();
        let input = "Look at /root/.ssh/id_ed25519, /var/home/alice/projects/app/src/main.rs, \
                     /run/user/1000/bus and ~/.config/gh/hosts.yml then /home/bob/code.";
        let redacted = session.redact(input);
        for secret in [
            "/root/.ssh/id_ed25519",
            "/var/home/alice",
            "/run/user/1000",
            "~/.config/gh/hosts.yml",
            "/home/bob",
        ] {
            assert!(!redacted.contains(secret), "{secret} leaked: {redacted}");
        }
        assert!(!redacted.contains("/var["), "dangling /var left behind: {redacted}");
        assert_eq!(session.rehydrate(&redacted), input);
    }

    #[test]
    fn test_linux_path_rules_keep_relative_and_lookalike_paths() {
        let mut session = RedactionSession::new();
        let input = "See docs/root/guide.md, ./root/x, src/.config/app.json, /rooted/file, \
                     ~/projects/app and the folder .ssh.";
        let redacted = session.redact(input);
        assert_eq!(redacted, input);
    }

    #[test]
    fn test_tilde_secret_directories_only_match_at_a_boundary() {
        let mut session = RedactionSession::new();
        let redacted = session.redact("cat ~/.aws/credentials; (~/.kube/config)");
        assert!(!redacted.contains("~/.aws"));
        assert!(!redacted.contains("~/.kube"));
        assert!(redacted.starts_with("cat [USER_PATH_"));
        // Not preceded by a boundary: left alone.
        assert_eq!(session.redact("foo~/.aws/x"), "foo~/.aws/x");
    }

    #[test]
    fn test_private_key_and_jwt_redaction() {
        let mut session = RedactionSession::new();

        let pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA0Y...\n-----END RSA PRIVATE KEY-----";
        let jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";

        let input = format!("Here is the key:\n{pem}\nand token: {jwt}");
        let redacted = session.redact(&input);

        assert!(redacted.contains("[PRIVATE_KEY_1]"));
        assert!(redacted.contains("[TOKEN_1]"));
        assert!(!redacted.contains("MIIEow"));

        let rehydrated = session.rehydrate(&redacted);
        assert_eq!(rehydrated, input);
    }

    #[test]
    fn test_email_dummy_domain_filtering() {
        let mut session = RedactionSession::new();

        let input = "Contact dev@example.com or test@localhost or real.user@company.io";
        let redacted = session.redact(input);

        assert!(redacted.contains("dev@example.com"));
        assert!(redacted.contains("test@localhost"));
        assert!(redacted.contains("[EMAIL_1]"));
        assert!(!redacted.contains("real.user@company.io"));

        let rehydrated = session.rehydrate(&redacted);
        assert_eq!(rehydrated, input);
    }

    #[test]
    fn test_luhn_card_detection_and_rehydration() {
        let mut session = RedactionSession::new();

        let valid_contiguous = "4532015112830366";
        let valid_hyphenated = "4111-1111-1111-1111";
        let invalid_luhn = "4532015112830367";
        let all_zeros = "0000000000000000";

        let input = format!(
            "Debug charge failure for card {valid_contiguous} and fallback {valid_hyphenated}, ignoring order {invalid_luhn} and {all_zeros}."
        );
        let redacted = session.redact(&input);

        assert!(redacted.contains("[CARD_1]"));
        assert!(redacted.contains("[CARD_2]"));
        assert!(!redacted.contains(valid_contiguous));
        assert!(!redacted.contains(valid_hyphenated));
        assert!(redacted.contains(invalid_luhn));
        assert!(redacted.contains(all_zeros));

        let rehydrated = session.rehydrate(&redacted);
        assert_eq!(rehydrated, input);
    }

    #[test]
    fn test_high_entropy_secret_detection_and_path_url_exclusions() {
        let mut session = RedactionSession::new();

        let random_secret = "a9F3kL8mN2pQ5rS7tV0wX4yZ6bC1dE8gH";
        let base64_secret = "K7gNU3sdo+OL0wNhqoVWhr3g6s1xYv72ol/pe/Unols=";
        let normal_path = "src/components/projects/BlockingPrivacyPreviewModal.tsx";
        let normal_url = "https://openrouter.ai/api/v1/chat/completions";
        let normal_ident = "ExcludeClipboardContentFromMonitorProcessing";

        assert!(shannon_entropy(random_secret) >= 4.3);
        assert!(shannon_entropy(base64_secret) >= 4.3);

        let input = format!(
            "Inspect {normal_path} calling {normal_url} ({normal_ident}) with {random_secret} and WEBHOOK_SIG={base64_secret}."
        );
        let redacted = session.redact(&input);

        assert!(redacted.contains("[SECRET_1]"));
        assert!(redacted.contains("[SECRET_2]"));
        assert!(!redacted.contains(random_secret));
        assert!(!redacted.contains(base64_secret));
        assert!(redacted.contains(normal_path));
        assert!(redacted.contains(normal_url));
        assert!(redacted.contains(normal_ident));

        let rehydrated = session.rehydrate(&redacted);
        assert_eq!(rehydrated, input);
    }

    #[test]
    fn test_json_quoted_multiword_basic_uri_pgp_and_hex_redaction() {
        let mut session = RedactionSession::new();
        let pgp = "-----BEGIN PGP PRIVATE KEY BLOCK-----\nVersion: GnuPG\nabcdef123456\n-----END PGP PRIVATE KEY BLOCK-----";
        let hex_key = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
        let input = format!(
            r#"{{"api_key": "my json secret value", "password": "multi word pass"}}
Authorization: Basic dXNlcjpwYXNzMTIzNA==
DATABASE_URL=postgres://admin:SuperPass123@10.0.0.5:5432/prod
{pgp}
HMAC_HEX={hex_key}"#
        );

        let redacted = session.redact(&input);
        assert!(!redacted.contains("my json secret value"));
        assert!(!redacted.contains("multi word pass"));
        assert!(!redacted.contains("dXNlcjpwYXNzMTIzNA=="));
        assert!(!redacted.contains("SuperPass123"));
        assert!(!redacted.contains("abcdef123456"));
        assert!(!redacted.contains(hex_key));
        assert!(redacted.contains("postgres://"));
        assert!(redacted.contains("Authorization: Basic [TOKEN_"));
        assert!(redacted.contains("[PRIVATE_KEY_1]"));

        let rehydrated = session.rehydrate(&redacted);
        assert_eq!(rehydrated, input);
    }

    #[test]
    fn test_irreversible_redaction_produces_masked_tokens_without_storing_originals() {
        let mut session = RedactionSession::new_irreversible();
        let input = r#"{"api_key": "sk-test-1234567890abcdef1234"} and postgres://u:p@localhost:5432/db"#;
        let redacted = session.redact(input);
        assert!(redacted.contains("[MASKED_"));
        assert!(!redacted.contains("sk-test-1234567890abcdef1234"));
        assert!(!redacted.contains("u:p"));
        assert_eq!(session.rehydrate(&redacted), redacted);
    }
}
