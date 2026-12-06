use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_PAYLOAD_CHARS: usize = 12_000;
const MAX_TREE_ENTRIES: usize = 150;
const MAX_FILE_READ_BYTES: u64 = 65_536; // 64 KB per file max

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IncludedFile {
    pub path: String,
    pub char_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProjectScanPreview {
    pub project_name: String,
    pub root_path: String,
    pub tree_summary: String,
    pub included_files: Vec<IncludedFile>,
    pub masked_secrets_count: usize,
    pub raw_payload: String,
}

/// Checks whether a given file path or directory is hard-excluded from reading or indexing.
pub fn is_hard_excluded(path: &Path, is_dir: bool) -> bool {
    let file_name = match path.file_name().and_then(|n| n.to_str()) {
        Some(name) => name,
        None => return false,
    };
    let lower_name = file_name.to_lowercase();

    // 1. Excluded directory names
    if is_dir {
        return matches!(
            lower_name.as_str(),
            ".git"
                | "node_modules"
                | "target"
                | "dist"
                | "build"
                | ".turbo"
                | ".next"
                | ".nuxt"
                | ".venv"
                | "venv"
                | "__pycache__"
                | ".idea"
                | ".vscode"
                | ".cache"
                | "coverage"
                | ".ssh"
                | ".aws"
                | ".gnupg"
                | "secrets"
                | ".secrets"
                | "credentials"
        );
    }

    // 2. Excluded secret file patterns
    if lower_name == ".env" || lower_name.starts_with(".env.") {
        return true;
    }
    if matches!(
        lower_name.as_str(),
        ".npmrc" | ".pypirc" | ".netrc" | ".dockercfg" | "credentials.json"
    ) || lower_name.starts_with("service-account") && lower_name.ends_with(".json")
    {
        return true;
    }
    if lower_name.starts_with("id_rsa")
        || lower_name.starts_with("id_ed25519")
        || lower_name.starts_with("id_ecdsa")
        || lower_name.starts_with("id_dsa")
    {
        return true;
    }
    if lower_name.starts_with("secret") || lower_name.starts_with("secrets") {
        return true;
    }
    if lower_name.ends_with(".pem")
        || lower_name.ends_with(".key")
        || lower_name.ends_with(".p12")
        || lower_name.ends_with(".pfx")
        || lower_name.ends_with(".p8")
        || lower_name.ends_with(".ppk")
        || lower_name.ends_with(".crt")
        || lower_name.ends_with(".mobileprovision")
        || lower_name.ends_with(".kdbx")
        || lower_name.ends_with(".jks")
    {
        return true;
    }

    // 2b. Lockfiles & minified/sourcemap bundle files
    if matches!(
        lower_name.as_str(),
        "package-lock.json"
            | "cargo.lock"
            | "yarn.lock"
            | "pnpm-lock.yaml"
            | "poetry.lock"
            | "composer.lock"
            | "bun.lockb"
            | "bun.lock"
            | "gemfile.lock"
            | "pipfile.lock"
            | "flake.lock"
            | "npm-shrinkwrap.json"
    ) || lower_name.ends_with(".min.js")
        || lower_name.ends_with(".min.mjs")
        || lower_name.ends_with(".min.cjs")
        || lower_name.ends_with(".min.css")
        || lower_name.ends_with(".map")
    {
        return true;
    }

    // 3. Binary extensions
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        let lower_ext = ext.to_lowercase();
        matches!(
            lower_ext.as_str(),
            "exe"
                | "dll"
                | "so"
                | "dylib"
                | "bin"
                | "o"
                | "a"
                | "lib"
                | "class"
                | "pyc"
                | "wasm"
                | "node"
                | "onnx"
                | "gguf"
                | "parquet"
                | "png"
                | "jpg"
                | "jpeg"
                | "gif"
                | "ico"
                | "webp"
                | "bmp"
                | "svg"
                | "tiff"
                | "zip"
                | "tar"
                | "gz"
                | "tgz"
                | "7z"
                | "rar"
                | "woff"
                | "woff2"
                | "ttf"
                | "otf"
                | "eot"
                | "mp4"
                | "mp3"
                | "wav"
                | "mov"
                | "avi"
                | "webm"
                | "pdf"
                | "docx"
                | "xlsx"
                | "pptx"
                | "db"
                | "sqlite"
                | "sqlite3"
        )
    } else {
        false
    }
}

/// Checks whether all components of a relative path pass hard-exclusion rules.
pub(crate) fn is_rel_path_hard_excluded(rel_path: &Path) -> bool {
    let comps: Vec<_> = rel_path.components().collect();
    for (idx, comp) in comps.iter().enumerate() {
        if let std::path::Component::Normal(os_str) = comp {
            let is_dir = idx + 1 < comps.len();
            if is_hard_excluded(Path::new(os_str), is_dir) {
                return true;
            }
        }
    }
    false
}

/// Verifies that `path` is a non-symlink regular file whose canonical location stays strictly
/// inside `canonical_root` and passes `is_rel_path_hard_excluded`.
pub(crate) fn is_safe_repo_file(canonical_root: &Path, path: &Path) -> bool {
    let Ok(sym_meta) = fs::symlink_metadata(path) else {
        return false;
    };
    if sym_meta.file_type().is_symlink() || !sym_meta.file_type().is_file() {
        return false;
    }
    let Ok(canonical_file) = fs::canonicalize(path) else {
        return false;
    };
    if !canonical_file.starts_with(canonical_root) || !canonical_file.is_file() {
        return false;
    }
    let Ok(rel) = canonical_file.strip_prefix(canonical_root) else {
        return false;
    };
    !is_rel_path_hard_excluded(rel)
}

/// Redacts potential secrets, keys, and tokens from source excerpts using the
/// unified irreversible `RedactionSession` detector set.
pub fn redact_secrets(input: &str) -> (String, usize) {
    let mut session = crate::security::redactor::RedactionSession::new_irreversible();
    let redacted = session.redact(input);
    let count = session.summary().total_masked;
    (redacted, count)
}

/// Preserves Windows UNC `\\` prefixes while normalizing regular paths cleanly.
pub fn format_display_root_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    if raw.starts_with("\\\\") {
        raw.to_string()
    } else {
        raw.replace('\\', "/")
    }
}

/// Scans a project directory, gathering file tree and sanitized snippets within budget.
pub fn scan_project_dir(root: &Path) -> Result<ProjectScanPreview, String> {
    if !root.exists() {
        return Err(format!("Project path does not exist: {}", root.display()));
    }
    if !root.is_dir() {
        return Err(format!("Project path is not a directory: {}", root.display()));
    }

    let project_name = root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("project")
        .to_string();

    let canonical_root = fs::canonicalize(root)
        .map_err(|e| format!("Failed to resolve project root '{}': {e}", root.display()))?;

    let mut walker = ignore::WalkBuilder::new(root);
    walker
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .follow_links(false)
        .max_depth(Some(10))
        .filter_entry(|entry| {
            if entry.depth() > 0 && (entry.path_is_symlink() || entry.file_type().map_or(true, |ft| ft.is_symlink())) {
                return false;
            }
            let is_dir = entry.file_type().map_or(false, |ft| ft.is_dir());
            !is_hard_excluded(entry.path(), is_dir)
        });

    let mut relative_file_paths: Vec<String> = Vec::new();
    let mut candidate_manifests: Vec<PathBuf> = Vec::new();
    let mut candidate_entry_points: Vec<PathBuf> = Vec::new();

    let key_manifest_names: HashSet<&str> = [
        "readme.md",
        "package.json",
        "cargo.toml",
        "pyproject.toml",
        "requirements.txt",
        "go.mod",
        "docker-compose.yml",
        "docker-compose.yaml",
        "claude.md",
        "agents.md",
        ".cursorrules",
        "tsconfig.json",
        "gemfile",
        "pom.xml",
        "build.gradle",
    ]
    .into_iter()
    .collect();

    let entry_point_rel_names: HashSet<&str> = [
        "src/main.rs",
        "src/lib.rs",
        "src/index.ts",
        "src/index.tsx",
        "src/app.tsx",
        "src/main.ts",
        "main.py",
        "app.py",
        "index.js",
        "server.js",
        "main.go",
    ]
    .into_iter()
    .collect();

    for result in walker.build() {
        let entry = match result {
            Ok(e) => e,
            Err(_) => continue,
        };

        let path = entry.path();
        if entry.path_is_symlink() {
            continue;
        }
        let is_dir = entry.file_type().map_or(false, |ft| ft.is_dir());

        if is_dir || entry.file_type().map_or(true, |ft| ft.is_symlink() || !ft.is_file()) {
            continue;
        }

        if is_hard_excluded(path, false) || !is_safe_repo_file(&canonical_root, path) {
            continue;
        }

        let rel_path = match path.strip_prefix(root) {
            Ok(p) => p.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };

        if relative_file_paths.len() < MAX_TREE_ENTRIES {
            relative_file_paths.push(rel_path.clone());
        }

        let lower_file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_lowercase();

        let lower_rel_path = rel_path.to_lowercase();

        if key_manifest_names.contains(lower_file_name.as_str()) {
            candidate_manifests.push(path.to_path_buf());
        } else if entry_point_rel_names.contains(lower_rel_path.as_str()) {
            candidate_entry_points.push(path.to_path_buf());
        }
    }

    relative_file_paths.sort();

    let mut included_files: Vec<IncludedFile> = Vec::new();
    let mut total_masked_secrets = 0;
    let mut content_sections: Vec<String> = Vec::new();

    let mut current_chars = 0;

    let tree_summary = relative_file_paths.join("\n");
    let tree_section = format!(
        "## Project Structure ({})\n```\n{}\n```\n",
        project_name,
        if tree_summary.is_empty() {
            "(empty tree)"
        } else {
            &tree_summary
        }
    );
    current_chars += tree_section.chars().count();
    content_sections.push(tree_section);

    for manifest_path in candidate_manifests {
        if current_chars >= MAX_PAYLOAD_CHARS {
            break;
        }

        let metadata = match fs::metadata(&manifest_path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if metadata.len() > MAX_FILE_READ_BYTES {
            continue;
        }

        let raw_content = match fs::read_to_string(&manifest_path) {
            Ok(c) => c,
            Err(_) => continue,
        };

        let rel = manifest_path
            .strip_prefix(root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| manifest_path.to_string_lossy().to_string());

        let (sanitized, masked_count) = redact_secrets(&raw_content);
        total_masked_secrets += masked_count;

        let char_limit = 2000.min(MAX_PAYLOAD_CHARS.saturating_sub(current_chars));
        let truncated: String = sanitized.chars().take(char_limit).collect();
        let section = format!("### Manifest: {}\n```\n{}\n```\n", rel, truncated.trim());

        current_chars += section.chars().count();
        included_files.push(IncludedFile {
            path: rel,
            char_count: truncated.chars().count(),
        });
        content_sections.push(section);
    }

    let mut entry_points_count = 0;
    for entry_path in candidate_entry_points {
        if entry_points_count >= 5 || current_chars >= MAX_PAYLOAD_CHARS {
            break;
        }

        let metadata = match fs::metadata(&entry_path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if metadata.len() > MAX_FILE_READ_BYTES {
            continue;
        }

        let raw_content = match fs::read_to_string(&entry_path) {
            Ok(c) => c,
            Err(_) => continue,
        };

        let rel = entry_path
            .strip_prefix(root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| entry_path.to_string_lossy().to_string());

        let (sanitized, masked_count) = redact_secrets(&raw_content);
        total_masked_secrets += masked_count;

        let first_lines: Vec<&str> = sanitized.lines().take(80).collect();
        let snippet = first_lines.join("\n");

        let char_limit = 1500.min(MAX_PAYLOAD_CHARS.saturating_sub(current_chars));
        let truncated: String = snippet.chars().take(char_limit).collect();
        let section = format!("### Entry Point: {}\n```\n{}\n```\n", rel, truncated.trim());

        current_chars += section.chars().count();
        included_files.push(IncludedFile {
            path: rel,
            char_count: truncated.chars().count(),
        });
        content_sections.push(section);
        entry_points_count += 1;
    }

    let mut raw_payload = content_sections.join("\n");
    if raw_payload.chars().count() > MAX_PAYLOAD_CHARS {
        raw_payload = raw_payload.chars().take(MAX_PAYLOAD_CHARS).collect();
        raw_payload.push_str("\n... [Truncated to fit 12,000 char scan budget]");
    }

    Ok(ProjectScanPreview {
        project_name,
        root_path: format_display_root_path(root),
        tree_summary,
        included_files,
        masked_secrets_count: total_masked_secrets,
        raw_payload,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hard_exclusions_directory() {
        assert!(is_hard_excluded(Path::new("project/node_modules"), true));
        assert!(is_hard_excluded(Path::new("project/.git"), true));
        assert!(is_hard_excluded(Path::new("project/target"), true));
        assert!(is_hard_excluded(Path::new("project/dist"), true));
        assert!(is_hard_excluded(Path::new("project/build"), true));
        assert!(is_hard_excluded(Path::new("project/.venv"), true));
        assert!(is_hard_excluded(Path::new("project/.ssh"), true));
        assert!(is_hard_excluded(Path::new("project/.aws"), true));
        assert!(is_hard_excluded(Path::new("project/.gnupg"), true));
        assert!(is_hard_excluded(Path::new("project/secrets"), true));
        assert!(is_hard_excluded(Path::new("project/credentials"), true));
        assert!(!is_hard_excluded(Path::new("project/src"), true));
    }

    #[test]
    fn test_hard_exclusions_files() {
        assert!(is_hard_excluded(Path::new(".env"), false));
        assert!(is_hard_excluded(Path::new(".env.local"), false));
        assert!(is_hard_excluded(Path::new(".env.production"), false));
        assert!(is_hard_excluded(Path::new("server.key"), false));
        assert!(is_hard_excluded(Path::new("cert.pem"), false));
        assert!(is_hard_excluded(Path::new("id_rsa"), false));
        assert!(is_hard_excluded(Path::new("id_rsa.pub"), false));
        assert!(is_hard_excluded(Path::new("id_ecdsa"), false));
        assert!(is_hard_excluded(Path::new("id_dsa"), false));
        assert!(is_hard_excluded(Path::new(".npmrc"), false));
        assert!(is_hard_excluded(Path::new(".pypirc"), false));
        assert!(is_hard_excluded(Path::new(".netrc"), false));
        assert!(is_hard_excluded(Path::new(".dockercfg"), false));
        assert!(is_hard_excluded(Path::new("auth.p8"), false));
        assert!(is_hard_excluded(Path::new("key.ppk"), false));
        assert!(is_hard_excluded(Path::new("ca.crt"), false));
        assert!(is_hard_excluded(Path::new("app.mobileprovision"), false));
        assert!(is_hard_excluded(Path::new("credentials.json"), false));
        assert!(is_hard_excluded(Path::new("service-account-prod.json"), false));
        assert!(is_hard_excluded(Path::new("secrets.json"), false));
        assert!(is_hard_excluded(Path::new("package-lock.json"), false));
        assert!(is_hard_excluded(Path::new("Cargo.lock"), false));
        assert!(is_hard_excluded(Path::new("yarn.lock"), false));
        assert!(is_hard_excluded(Path::new("pnpm-lock.yaml"), false));
        assert!(is_hard_excluded(Path::new("bundle.min.js"), false));
        assert!(is_hard_excluded(Path::new("app.js.map"), false));
        assert!(is_hard_excluded(Path::new("app.exe"), false));
        assert!(is_hard_excluded(Path::new("image.png"), false));
        assert!(!is_hard_excluded(Path::new("Cargo.toml"), false));
        assert!(!is_hard_excluded(Path::new("src/main.rs"), false));
    }

    #[test]
    fn test_unc_prefix_preserved() {
        assert_eq!(
            format_display_root_path(Path::new(r"\\server\share\repo")),
            r"\\server\share\repo"
        );
        assert_eq!(
            format_display_root_path(Path::new(r"D:\dev\exord")),
            "D:/dev/exord"
        );
    }

    #[test]
    fn test_redact_secrets() {
        let input = r#"
            API_KEY = "sk-1234567890abcdef1234567890"
            Bearer: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozydozydozy
            secret_token = "mySuperSecretPassword123"
        "#;
        let (sanitized, count) = redact_secrets(input);
        assert!(count >= 3);
        assert!(!sanitized.contains("sk-1234567890abcdef1234567890"));
        assert!(!sanitized.contains("mySuperSecretPassword123"));
        assert!(sanitized.contains("[MASKED_"));
    }

    #[test]
    fn test_scanner_skips_symlink_outside_root_and_secret_targets() {
        let dir = std::env::temp_dir().join(format!("exord_scanner_sym_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let repo = dir.join("repo");
        fs::create_dir_all(&repo).unwrap();

        let outside_secret = dir.join(".env");
        fs::write(&outside_secret, "OUTSIDE_API_KEY=plain_unredacted_env_secret_value\n").unwrap();
        fs::write(repo.join("Cargo.toml"), "[package]\nname = \"demo\"\n").unwrap();

        #[cfg(windows)]
        let sym_created = std::os::windows::fs::symlink_file(&outside_secret, repo.join("README.md")).is_ok();
        #[cfg(unix)]
        let sym_created = std::os::unix::fs::symlink(&outside_secret, repo.join("README.md")).is_ok();

        if sym_created {
            let preview = scan_project_dir(&repo).expect("Scan should succeed cleanly");
            assert!(
                !preview.raw_payload.contains("plain_unredacted_env_secret_value"),
                "Symlink target outside repo must not be read"
            );
            assert!(
                !preview.included_files.iter().any(|f| f.path == "README.md"),
                "Symlinked README.md must not be included"
            );
        }

        let _ = fs::remove_dir_all(&dir);
    }
}
