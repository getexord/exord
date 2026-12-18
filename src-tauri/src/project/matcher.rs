//! Picks a registered project from the explicit paths in a prompt.
//!
//! Phase 1 only: it looks at path strings (and checks that a relative path exists as a
//! file, which reads metadata only). File contents are never read here; that happens
//! later, after a project is chosen, in the retriever.

use crate::project::store::RegisteredProject;
use regex::Regex;
use std::path::Path;
use std::sync::OnceLock;

/// Weight of an absolute path that lies inside a project root.
const ABSOLUTE_PATH_SCORE: usize = 3;
/// Weight of a relative path or `@file` mention that exists inside a project root.
const RELATIVE_PATH_SCORE: usize = 1;
/// Mentions beyond this are ignored: a prompt that lists dozens of paths is a log dump.
const MAX_MENTIONS: usize = 30;

static ABSOLUTE_PATH_REGEX: OnceLock<Regex> = OnceLock::new();
static RELATIVE_PATH_REGEX: OnceLock<Regex> = OnceLock::new();

fn absolute_path_regex() -> &'static Regex {
    ABSOLUTE_PATH_REGEX.get_or_init(|| {
        Regex::new(r#"(?:^|[\s"'(=])((?:[A-Za-z]:[\\/]|/)[^\s"'`<>|*?()\[\],;]+)"#)
            .expect("valid regex")
    })
}

fn relative_path_regex() -> &'static Regex {
    RELATIVE_PATH_REGEX.get_or_init(|| {
        Regex::new(r#"(?:^|[\s"'(=@])((?:\.{0,2}/)?[A-Za-z0-9_\-.]+(?:[\\/][A-Za-z0-9_\-.]+)+\.[A-Za-z0-9]{1,8})"#)
            .expect("valid regex")
    })
}

fn normalize(path: &str) -> String {
    let unified = path.trim().replace('\\', "/");
    let trimmed = unified.trim_end_matches(|c: char| c == '/' || c == '.' || c == ':');
    // Windows paths are case-insensitive; Unix paths are not.
    if trimmed.as_bytes().get(1) == Some(&b':') {
        trimmed.to_ascii_lowercase()
    } else {
        trimmed.to_string()
    }
}

fn is_inside(root: &str, path: &str) -> bool {
    !root.is_empty()
        && (path == root
            || (path.starts_with(root) && path.as_bytes().get(root.len()) == Some(&b'/')))
}

/// Score of every project for this prompt. `exists` answers "is this a file?" so the
/// scoring can be tested without a file system.
pub fn score_projects(
    prompt: &str,
    projects: &[RegisteredProject],
    exists: &dyn Fn(&Path) -> bool,
) -> Vec<usize> {
    let roots: Vec<String> = projects.iter().map(|p| normalize(&p.path)).collect();
    let mut scores = vec![0usize; projects.len()];

    let mut absolute: Vec<String> = Vec::new();
    for caps in absolute_path_regex().captures_iter(prompt).take(MAX_MENTIONS) {
        if let Some(m) = caps.get(1) {
            absolute.push(normalize(m.as_str()));
        }
    }
    for path in &absolute {
        for (i, root) in roots.iter().enumerate() {
            if is_inside(root, path) {
                scores[i] += ABSOLUTE_PATH_SCORE;
            }
        }
    }

    let mut relative: Vec<String> =
        crate::project::retriever::extract_explicit_file_mentions(prompt);
    for caps in relative_path_regex().captures_iter(prompt).take(MAX_MENTIONS) {
        if let Some(m) = caps.get(1) {
            relative.push(m.as_str().replace('\\', "/"));
        }
    }
    relative.sort();
    relative.dedup();
    for mention in relative.iter().take(MAX_MENTIONS) {
        let rel = mention.trim_start_matches("./");
        if rel.is_empty() || rel.starts_with('/') || rel.contains("..") {
            continue;
        }
        for (i, project) in projects.iter().enumerate() {
            if exists(&Path::new(&project.path).join(rel)) {
                scores[i] += RELATIVE_PATH_SCORE;
            }
        }
    }
    scores
}

/// The project whose explicit paths clearly win, if any. "Clearly" means it has a
/// positive score and at least twice the score of the runner-up.
pub fn pick_winner(scores: &[usize]) -> Option<usize> {
    let (best_idx, best) = scores.iter().copied().enumerate().max_by_key(|(_, s)| *s)?;
    if best == 0 {
        return None;
    }
    let runner_up = scores
        .iter()
        .copied()
        .enumerate()
        .filter(|(i, _)| *i != best_idx)
        .map(|(_, s)| s)
        .max()
        .unwrap_or(0);
    (best >= runner_up * 2).then_some(best_idx)
}

/// Id of the project the prompt's explicit paths point to.
pub fn match_project(prompt: &str, projects: &[RegisteredProject]) -> Option<String> {
    if projects.is_empty() || prompt.trim().is_empty() {
        return None;
    }
    let scores = score_projects(prompt, projects, &|p| p.is_file());
    pick_winner(&scores).map(|i| projects[i].id.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(id: &str, path: &str) -> RegisteredProject {
        RegisteredProject {
            id: id.to_string(),
            name: id.to_string(),
            path: path.to_string(),
            start_prompt: String::new(),
            last_scanned_at: String::new(),
            external_api_consent: false,
        }
    }

    fn projects() -> Vec<RegisteredProject> {
        vec![
            project("web", "D:\\dev\\web-app"),
            project("api", "/home/alice/api"),
            project("tool", "/home/alice/tool"),
        ]
    }

    fn files(existing: &'static [&'static str]) -> impl Fn(&Path) -> bool {
        move |p: &Path| {
            let s = p.to_string_lossy().replace('\\', "/");
            existing.iter().any(|e| s == *e)
        }
    }

    #[test]
    fn absolute_windows_path_matches_case_insensitively() {
        let p = projects();
        let scores = score_projects("fix d:/DEV/web-app/src/main.ts please", &p, &|_| false);
        assert_eq!(scores, vec![3, 0, 0]);
        assert_eq!(pick_winner(&scores), Some(0));
    }

    #[test]
    fn absolute_unix_path_must_stay_inside_the_root() {
        let p = projects();
        let inside = score_projects("see /home/alice/api/src/lib.rs", &p, &|_| false);
        assert_eq!(inside, vec![0, 3, 0]);
        // `/home/alice/api-old` only shares a prefix with the root.
        let sibling = score_projects("see /home/alice/api-old/src/lib.rs", &p, &|_| false);
        assert_eq!(sibling, vec![0, 0, 0]);
        assert_eq!(pick_winner(&sibling), None);
    }

    #[test]
    fn relative_paths_count_only_when_the_file_exists() {
        let p = projects();
        let exists = files(&["/home/alice/api/src/db/mod.rs"]);
        let scores = score_projects("refactor src/db/mod.rs and src/nope/x.rs", &p, &exists);
        assert_eq!(scores, vec![0, 1, 0]);
        assert_eq!(pick_winner(&scores), Some(1));
    }

    #[test]
    fn at_mentions_are_checked_too() {
        let p = projects();
        let exists = files(&["/home/alice/tool/main.rs"]);
        let scores = score_projects("explain @main.rs", &p, &exists);
        assert_eq!(scores, vec![0, 0, 1]);
    }

    #[test]
    fn ambiguous_matches_pick_nothing() {
        let p = projects();
        let exists = files(&["/home/alice/api/src/a.rs", "/home/alice/tool/src/a.rs"]);
        let scores = score_projects("look at src/a.rs", &p, &exists);
        assert_eq!(scores, vec![0, 1, 1]);
        assert_eq!(pick_winner(&scores), None);
    }

    #[test]
    fn a_clear_lead_wins_but_a_close_race_does_not() {
        assert_eq!(pick_winner(&[0, 4, 2]), Some(1));
        assert_eq!(pick_winner(&[0, 3, 2]), None);
        assert_eq!(pick_winner(&[0, 0, 0]), None);
        assert_eq!(pick_winner(&[]), None);
    }

    #[test]
    fn traversal_and_absolute_relative_mentions_are_ignored() {
        let p = projects();
        let scores = score_projects("open ../secrets/key.pem", &p, &|_| true);
        assert_eq!(scores, vec![0, 0, 0]);
    }

    #[test]
    fn prompts_without_paths_or_projects_match_nothing() {
        assert_eq!(match_project("make this faster", &projects()), None);
        assert_eq!(match_project("   ", &projects()), None);
        assert_eq!(match_project("/home/alice/api/x.rs", &[]), None);
    }
}
