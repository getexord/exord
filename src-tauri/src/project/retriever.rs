use crate::project::scanner::{
    is_hard_excluded, is_rel_path_hard_excluded, is_safe_repo_file, redact_secrets,
};
use crate::project::terms::{is_polish_stop_word, search_terms};
use regex::Regex;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const MAX_WALK_PATHS: usize = 5_000;
const MAX_CONTENT_SCAN_FILES: usize = 120;
const MAX_TOP_FILES: usize = 4;
const MAX_FILE_READ_BYTES: u64 = 65_536; // 64 KB
const MAX_START_PROMPT_CHARS: usize = 4_000;
const DEFAULT_COMBINED_BUDGET: usize = 7_500;

#[derive(Debug, Clone)]
pub struct RetrievedSnippet {
    pub relative_path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct RetrievedContext {
    pub files_referenced: Vec<String>,
    pub combined_context: String,
    pub snippets_count: usize,
    pub matched_files_count: usize,
    pub top_file_share: f32,
}

static STOP_WORDS: OnceLock<HashSet<&'static str>> = OnceLock::new();

fn get_stop_words() -> &'static HashSet<&'static str> {
    STOP_WORDS.get_or_init(|| {
        [
            // English common words
            "the", "is", "at", "which", "on", "a", "an", "and", "or", "in", "to", "for", "with",
            "by", "from", "of", "this", "that", "it", "as", "be", "can", "will", "do", "how",
            "what", "when", "where", "why", "who", "should", "would", "could", "have", "has",
            "had", "not", "but", "all", "any", "some", "my", "your", "their", "our", "please",
            "make", "add", "fix", "update", "change", "refactor", "create", "write", "check",
        ]
        .into_iter()
        .collect()
    })
}

/// Extracts meaningful technical keywords, identifiers, and filenames from user prompt.
pub fn extract_prompt_keywords(prompt: &str) -> Vec<String> {
    let mut keywords = Vec::new();
    let mut seen = HashSet::new();

    let stop_words = get_stop_words();

    // 1. Regex for file paths / filenames (e.g. `main.rs`, `src/App.tsx`, `components/Popup.tsx`)
    let file_re = Regex::new(r"[a-zA-Z0-9_\-\./\\]+\.[a-zA-Z0-9]{1,6}").expect("valid regex");
    for m in file_re.find_iter(prompt) {
        let val = m.as_str().replace('\\', "/");
        let lower = val.to_lowercase();
        if !seen.contains(&lower) {
            seen.insert(lower);
            keywords.push(val);
        }
    }

    // 2. Regex for code identifiers: snake_case, camelCase, PascalCase, or double-colon paths
    let ident_re = Regex::new(
        r"[a-zA-Z_][a-zA-Z0-9_]*(?:::[a-zA-Z_][a-zA-Z0-9_]*)+|[a-z0-9]+(?:_[a-z0-9]+)+|[a-z]+[A-Z][a-zA-Z0-9]*|[A-Z][a-z0-9]+[A-Z][a-zA-Z0-9]*",
    )
    .expect("valid regex");

    for m in ident_re.find_iter(prompt) {
        let val = m.as_str();
        let lower = val.to_lowercase();
        if !seen.contains(&lower) {
            seen.insert(lower);
            keywords.push(val.to_string());
        }
    }

    // 3. General technical words (length >= 3, not in stop words)
    let word_re = Regex::new(r"[\p{L}\p{N}_]{3,}").expect("valid regex");
    for m in word_re.find_iter(prompt) {
        let val = m.as_str();
        let lower = val.to_lowercase();
        if !stop_words.contains(lower.as_str())
            && !is_polish_stop_word(&lower)
            && !seen.contains(&lower)
        {
            seen.insert(lower);
            keywords.push(val.to_string());
        }
    }

    keywords
}

/// Extracts explicit `@file` / `@path` mentions from the user prompt.
pub fn extract_explicit_file_mentions(prompt: &str) -> Vec<String> {
    let mut mentions = Vec::new();
    let mut seen = HashSet::new();
    let at_re = Regex::new(r"@([a-zA-Z0-9_\-\./\\]+)(?::\d+(?:-\d+)?)?").expect("valid regex");
    for caps in at_re.captures_iter(prompt) {
        if let Some(m) = caps.get(1) {
            let cleaned = m
                .as_str()
                .trim_matches(|c: char| matches!(c, '.' | ',' | ';' | ':' | ')' | ']' | '\'' | '"'))
                .replace('\\', "/");
            if !cleaned.is_empty() {
                let lower = cleaned.to_lowercase();
                if seen.insert(lower) {
                    mentions.push(cleaned);
                }
            }
        }
    }
    mentions
}

/// Resolves an explicit `@file` mention inside `root`, verifying canonical containment
/// (no `../` or symlink escape) and hard-exclusion rules on all components.
fn resolve_explicit_mention_in_root(root: &Path, mention: &str) -> Option<(PathBuf, String)> {
    let canonical_root = fs::canonicalize(root).ok()?;
    let rel_candidate = mention.trim_start_matches("./").trim_start_matches('/');
    if rel_candidate.is_empty() || rel_candidate.contains("..") {
        return None;
    }
    let joined = root.join(rel_candidate);
    if !is_safe_repo_file(&canonical_root, &joined) {
        return None;
    }
    let canonical_file = fs::canonicalize(&joined).ok()?;
    let rel = canonical_file.strip_prefix(&canonical_root).ok()?;
    if is_rel_path_hard_excluded(rel) {
        return None;
    }
    let rel_str = rel.to_string_lossy().replace('\\', "/");
    Some((canonical_file, rel_str))
}

#[derive(Debug)]
struct ScoredFile {
    path: PathBuf,
    rel_path: String,
    score: usize,
}

/// Searches project files matching explicit `@file` mentions and extracted prompt keywords.
/// Phase 1 scores paths across up to `MAX_WALK_PATHS` without reading file contents;
/// Phase 2 reads contents only for top path matches + up to `MAX_CONTENT_SCAN_FILES`.
fn search_relevant_files(
    root: &Path,
    explicit_mentions: &[String],
    keywords: &[String],
) -> (Vec<ScoredFile>, usize, f32) {
    if (explicit_mentions.is_empty() && keywords.is_empty()) || !root.exists() || !root.is_dir() {
        return (Vec::new(), 0, 0.0);
    }

    let Ok(canonical_root) = fs::canonicalize(root) else {
        return (Vec::new(), 0, 0.0);
    };

    let mut path_scores: std::collections::HashMap<String, ScoredFile> =
        std::collections::HashMap::new();

    // 1. Direct canonicalized resolution for explicit @file mentions
    for mention in explicit_mentions {
        if let Some((canon_path, rel_path)) = resolve_explicit_mention_in_root(root, mention) {
            path_scores.insert(
                rel_path.clone(),
                ScoredFile {
                    path: canon_path,
                    rel_path,
                    score: 500,
                },
            );
        }
    }

    // 2. Full tree path scoring (no file content reads during traversal; block symlinks)
    let mut walker = ignore::WalkBuilder::new(root);
    walker
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .follow_links(false)
        .max_depth(Some(16))
        .filter_entry(|entry| {
            if entry.depth() > 0 && (entry.path_is_symlink() || entry.file_type().map_or(true, |ft| ft.is_symlink())) {
                return false;
            }
            let is_dir = entry.file_type().map_or(false, |ft| ft.is_dir());
            !is_hard_excluded(entry.path(), is_dir)
        });

    let mut all_paths: Vec<(PathBuf, String, usize)> = Vec::new();
    let mut files_walked = 0usize;
    let lower_mentions: Vec<String> = explicit_mentions.iter().map(|m| m.to_lowercase()).collect();
    let lower_keywords: Vec<String> = keywords.iter().map(|k| k.to_lowercase()).collect();

    for result in walker.build() {
        let entry = match result {
            Ok(e) => e,
            Err(_) => continue,
        };

        let path = entry.path();
        if entry.path_is_symlink() || entry.file_type().map_or(true, |ft| ft.is_symlink() || ft.is_dir() || !ft.is_file()) {
            continue;
        }
        if is_hard_excluded(path, false) || !is_safe_repo_file(&canonical_root, path) {
            continue;
        }

        files_walked += 1;
        if files_walked > MAX_WALK_PATHS {
            break;
        }

        let rel_path = match path.strip_prefix(root) {
            Ok(p) => p.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };

        let lower_rel = rel_path.to_lowercase();
        let mut p_score = 0usize;

        for m_lower in &lower_mentions {
            if lower_rel == *m_lower || lower_rel.ends_with(&format!("/{m_lower}")) {
                p_score += 500;
            } else if lower_rel.contains(m_lower) {
                p_score += 200;
            }
        }

        for kw_lower in &lower_keywords {
            if lower_rel.ends_with(kw_lower) {
                p_score += 80;
            } else if lower_rel.contains(kw_lower) {
                p_score += 35;
            }
        }

        all_paths.push((path.to_path_buf(), rel_path, p_score));
    }

    // Prioritize higher path scores before capping content reads
    all_paths.sort_by(|a, b| b.2.cmp(&a.2));

    let mut content_reads = 0usize;
    for (path, rel_path, path_score) in all_paths {
        let existing_score = path_scores.get(&rel_path).map(|f| f.score).unwrap_or(0);
        let mut total_score = existing_score.max(path_score);

        if content_reads < MAX_CONTENT_SCAN_FILES || path_score > 0 || existing_score >= 500 {
            if let Ok(metadata) = fs::metadata(&path) {
                if metadata.len() <= MAX_FILE_READ_BYTES {
                    if let Ok(content) = fs::read_to_string(&path) {
                        content_reads += 1;
                        let content_lower = content.to_lowercase();
                        for kw_lower in &lower_keywords {
                            let occurrences = content_lower.matches(kw_lower).count();
                            if occurrences > 0 {
                                total_score += 5 + 2 * occurrences.min(10);
                            }
                        }
                    }
                }
            }
        }

        if total_score > 0 {
            path_scores.insert(
                rel_path.clone(),
                ScoredFile {
                    path,
                    rel_path,
                    score: total_score,
                },
            );
        }
    }

    let mut scored_files: Vec<ScoredFile> = path_scores.into_values().collect();
    scored_files.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.rel_path.cmp(&b.rel_path)));
    let matched_count = scored_files.len();
    let total_score: usize = scored_files.iter().map(|f| f.score).sum();
    let top_score = scored_files.first().map(|f| f.score).unwrap_or(0);
    let top_file_share = if total_score > 0 {
        (top_score as f32) / (total_score as f32)
    } else {
        0.0
    };
    scored_files.truncate(MAX_TOP_FILES);
    (scored_files, matched_count, top_file_share)
}

/// Extracts a cohesive multi-line code window around matching keywords.
fn extract_file_snippet(
    file_content: &str,
    keywords: &[String],
    max_lines: usize,
) -> Option<(usize, usize, String)> {
    let lines: Vec<&str> = file_content.lines().collect();
    if lines.is_empty() {
        return None;
    }

    // Find the line with the highest keyword concentration
    let mut best_line = 0;
    let mut highest_match_count = 0;

    for (line_idx, line) in lines.iter().enumerate() {
        let line_lower = line.to_lowercase();
        let mut match_count = 0;
        for kw in keywords {
            if line_lower.contains(&kw.to_lowercase()) {
                match_count += 1;
            }
        }
        if match_count > highest_match_count {
            highest_match_count = match_count;
            best_line = line_idx;
        }
    }

    // Window around best matching line
    let half_window = max_lines / 2;
    let start_idx = best_line.saturating_sub(half_window);
    let end_idx = (start_idx + max_lines).min(lines.len());

    let snippet_lines = &lines[start_idx..end_idx];
    let snippet_text = snippet_lines.join("\n");

    Some((start_idx + 1, end_idx, snippet_text))
}

pub fn escape_xml_attr(val: &str) -> String {
    val.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

pub fn sanitize_xml_body(val: &str) -> String {
    val.replace("</user_prompt>", "&lt;/user_prompt&gt;")
        .replace("</project_context>", "&lt;/project_context&gt;")
        .replace("</snippet>", "&lt;/snippet&gt;")
        .replace("</start_prompt>", "&lt;/start_prompt&gt;")
        .replace("</relevant_code_snippets>", "&lt;/relevant_code_snippets&gt;")
        .replace("</signals>", "&lt;/signals&gt;")
}

/// Retrieves prompt-relevant code context from the project codebase,
/// enforcing strict character budget limits and token/secret redaction.
pub fn retrieve_project_code_context(
    root_path: &str,
    prompt: &str,
    start_prompt: &str,
    max_total_chars: Option<usize>,
) -> RetrievedContext {
    let budget = max_total_chars.unwrap_or(DEFAULT_COMBINED_BUDGET);
    let root = Path::new(root_path);

    let explicit_mentions = extract_explicit_file_mentions(prompt);
    let keywords = search_terms(prompt, &extract_prompt_keywords(prompt), start_prompt);
    let (top_files, matched_files_count, top_file_share) =
        search_relevant_files(root, &explicit_mentions, &keywords);

    let mut files_referenced = Vec::new();
    let mut snippets: Vec<RetrievedSnippet> = Vec::new();

    let (raw_sanitized_sp, _) = if start_prompt.trim().is_empty() {
        (String::new(), 0)
    } else {
        redact_secrets(start_prompt.trim())
    };
    let start_prompt_cap = MAX_START_PROMPT_CHARS.min(budget / 2 + 500);
    let sanitized_start_prompt = if raw_sanitized_sp.chars().count() > start_prompt_cap {
        let truncated: String = raw_sanitized_sp.chars().take(start_prompt_cap).collect();
        format!("{truncated}\n... [start prompt truncated]")
    } else {
        raw_sanitized_sp
    };
    let mut current_chars = sanitized_start_prompt.chars().count() + 64;

    for file in top_files {
        if current_chars >= budget {
            break;
        }

        let content = match fs::read_to_string(&file.path) {
            Ok(c) => c,
            Err(_) => continue,
        };

        if let Some((start_line, end_line, raw_snippet)) =
            extract_file_snippet(&content, &keywords, 45)
        {
            // Apply secret redaction to the snippet
            let (sanitized_snippet, _) = redact_secrets(&raw_snippet);
            let char_count = sanitized_snippet.chars().count();

            if current_chars + char_count > budget {
                let remaining = budget.saturating_sub(current_chars);
                if remaining > 100 {
                    let truncated: String = sanitized_snippet.chars().take(remaining).collect();
                    files_referenced.push(file.rel_path.clone());
                    snippets.push(RetrievedSnippet {
                        relative_path: file.rel_path,
                        start_line,
                        end_line,
                        content: format!("{truncated}\n... [snippet truncated]"),
                    });
                }
                break;
            }

            current_chars += char_count;
            files_referenced.push(file.rel_path.clone());
            snippets.push(RetrievedSnippet {
                relative_path: file.rel_path,
                start_line,
                end_line,
                content: sanitized_snippet,
            });
        }
    }

    // Assemble structured XML context
    let mut xml = String::new();
    xml.push_str("<project_context>\n");

    if !sanitized_start_prompt.is_empty() {
        xml.push_str("<start_prompt>\n");
        xml.push_str(&sanitize_xml_body(&sanitized_start_prompt));
        xml.push_str("\n</start_prompt>\n");
    }

    if !snippets.is_empty() {
        xml.push_str("<relevant_code_snippets>\n");
        for snip in &snippets {
            xml.push_str(&format!(
                "<snippet file=\"{}\" lines=\"{}-{}\">\n{}\n</snippet>\n",
                escape_xml_attr(&snip.relative_path),
                snip.start_line,
                snip.end_line,
                sanitize_xml_body(&snip.content)
            ));
        }
        xml.push_str("</relevant_code_snippets>\n");
    }

    xml.push_str("</project_context>");

    let snippets_count = snippets.len();

    RetrievedContext {
        files_referenced,
        combined_context: xml,
        snippets_count,
        matched_files_count,
        top_file_share,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_prompt_keywords() {
        let prompt = "Refactor auth.rs to use JWT tokens in src/handlers/login.tsx with authenticateUser";
        let keywords = extract_prompt_keywords(prompt);

        assert!(keywords.contains(&"auth.rs".to_string()));
        assert!(keywords.contains(&"src/handlers/login.tsx".to_string()));
        assert!(keywords.contains(&"authenticateUser".to_string()));
        assert!(keywords.contains(&"tokens".to_string()));
        assert!(!keywords.contains(&"to".to_string())); // Stop word
        assert!(!keywords.contains(&"in".to_string())); // Stop word
    }

    #[test]
    fn test_polish_prompt_finds_english_code() {
        let dir = std::env::temp_dir().join(format!("exord_retriever_pl_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src/SaveButton.tsx"), "export const SaveButton = () => null;").unwrap();
        fs::write(dir.join("src/server.ts"), "export const listen = () => null;").unwrap();

        let ctx = retrieve_project_code_context(
            dir.to_str().unwrap(),
            "zmień wygląd przycisków",
            "",
            None,
        );
        assert_eq!(ctx.files_referenced, vec!["src/SaveButton.tsx".to_string()]);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_snippet_extraction_and_redaction() {
        let fake_code = r#"
fn setup_credentials() {
    let api_key = "sk-1234567890abcdef1234567890";
    let token = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozydozydozy";
    println!("Init auth handler");
}
"#;
        let keywords = vec!["setup_credentials".to_string(), "api_key".to_string()];
        let (start, end, snippet) =
            extract_file_snippet(fake_code, &keywords, 20).expect("snippet extracted");

        assert_eq!(start, 1);
        assert!(end >= 4);

        let (sanitized, count) = redact_secrets(&snippet);
        assert!(count >= 2);
        assert!(!sanitized.contains("sk-1234567890abcdef1234567890"));
        assert!(sanitized.contains("[MASKED_"));
    }

    #[test]
    fn test_deep_at_file_mention_exceeding_300_files_and_traversal_blocking() {
        let dir = std::env::temp_dir().join(format!("exord_retriever_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // Create > 320 dummy files so alphabetical traversal hits > 300 entries first
        let filler_dir = dir.join("aaa_filler");
        fs::create_dir_all(&filler_dir).unwrap();
        for i in 0..320 {
            fs::write(filler_dir.join(format!("f_{i:03}.txt")), "filler").unwrap();
        }

        // Create a deeply nested target (> depth 5) and a secret directory
        let deep_dir = dir.join("zzz/a/b/c/d/e/f");
        fs::create_dir_all(&deep_dir).unwrap();
        fs::write(
            deep_dir.join("target_handler.rs"),
            "pub fn target_handler_logic() -> bool { true }",
        )
        .unwrap();

        let ssh_dir = dir.join(".ssh");
        fs::create_dir_all(&ssh_dir).unwrap();
        fs::write(ssh_dir.join("id_rsa"), "SECRET_SSH_DATA").unwrap();

        // Huge start_prompt > 7500 chars must not starve snippets
        let huge_start_prompt = "x".repeat(9_000);
        let ctx = retrieve_project_code_context(
            dir.to_str().unwrap(),
            "Fix @zzz/a/b/c/d/e/f/target_handler.rs and ignore @.ssh/id_rsa and @../outside.txt",
            &huge_start_prompt,
            None,
        );

        assert!(ctx
            .files_referenced
            .iter()
            .any(|f| f.ends_with("target_handler.rs")));
        assert!(ctx.combined_context.contains("target_handler_logic"));
        assert!(!ctx.combined_context.contains("SECRET_SSH_DATA"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_retriever_blocks_symlink_escape() {
        let dir = std::env::temp_dir().join(format!("exord_retriever_sym_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let repo = dir.join("repo");
        fs::create_dir_all(repo.join("src")).unwrap();

        let outside = dir.join("secret_notes.txt");
        fs::write(&outside, "secret_handler token_leak_sentinel").unwrap();

        #[cfg(windows)]
        let sym_ok = std::os::windows::fs::symlink_file(&outside, repo.join("src/secret_handler.rs")).is_ok();
        #[cfg(unix)]
        let sym_ok = std::os::unix::fs::symlink(&outside, repo.join("src/secret_handler.rs")).is_ok();

        if sym_ok {
            let ctx = retrieve_project_code_context(
                repo.to_str().unwrap(),
                "Fix @src/secret_handler.rs secret_handler issue",
                "",
                None,
            );
            assert!(!ctx.combined_context.contains("token_leak_sentinel"));
            assert!(!ctx.files_referenced.iter().any(|f| f.contains("secret_handler.rs")));
        }

        let _ = fs::remove_dir_all(&dir);
    }
}
