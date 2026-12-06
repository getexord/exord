use regex::Regex;
use std::collections::HashMap;
use std::sync::OnceLock;

static PROTECTED_BLOCK_REGEX: OnceLock<Regex> = OnceLock::new();

fn get_protected_block_regex() -> &'static Regex {
    PROTECTED_BLOCK_REGEX.get_or_init(|| {
        Regex::new(
            r"(?s)<!--\s*EXORD:PROTECTED:([A-Za-z0-9_-]+):START\s*-->(.*?)<!--\s*EXORD:PROTECTED:([A-Za-z0-9_-]+):END\s*-->",
        )
        .expect("valid regex")
    })
}

pub const START_PROMPT_SYSTEM_INSTRUCTION: &str = r#"You are Exord, an expert developer tool that creates foundational Start Prompts for coding AI agents (Claude Code, Cursor, Cline, Antigravity, etc.).

Analyze the project structure, configuration manifests, and code excerpts provided.
Generate a concise, factual, high-utility project overview (maximum 8,000 characters).

Your output MUST be formatted strictly using Exord's standard markdown section markers:

<!-- EXORD:AUTO:START -->
## Purpose & Stack
- **Primary Goal:** Concise summary of what the project does.
- **Tech Stack:** Languages, frameworks, key libraries, runtime.

## Architecture & Key Paths
- Key architectural patterns and folder layout.
- Important entry points, files, and their responsibilities.

## Commands & Verification
- Dev, test, lint, and build commands (derived from manifests).
<!-- EXORD:AUTO:END -->

<!-- EXORD:PROTECTED:RULES:START -->
## Coding Conventions & Rules
(Add custom project rules here - Exord will never overwrite this block)
<!-- EXORD:PROTECTED:RULES:END -->

<!-- EXORD:PROTECTED:GLOSSARY:START -->
## Domain Glossary (PL/EN)
(Add project-specific terminology, domain models, or translations here)
<!-- EXORD:PROTECTED:GLOSSARY:END -->

Do not output conversational greetings, intro text, or outro text. Return ONLY the Markdown with the markers above."#;

/// Audits and refreshes a start prompt, ensuring that user-edited protected blocks
/// (`<!-- EXORD:PROTECTED:... -->`) from `existing_prompt` are preserved untouched,
/// while `<!-- EXORD:AUTO:... -->` is updated from `new_generated`.
pub fn audit_or_refresh_start_prompt(existing_prompt: &str, new_generated: &str) -> String {
    if existing_prompt.trim().is_empty() {
        return new_generated.to_string();
    }

    // Extract all protected blocks from existing prompt:
    // <!-- EXORD:PROTECTED:<id>:START --><body><!-- EXORD:PROTECTED:<id>:END -->
    let block_re = get_protected_block_regex();

    let mut preserved_blocks: HashMap<String, String> = HashMap::new();
    for cap in block_re.captures_iter(existing_prompt) {
        if let (Some(start_id), Some(body_match), Some(end_id)) =
            (cap.get(1), cap.get(2), cap.get(3))
        {
            if start_id.as_str() == end_id.as_str() {
                preserved_blocks.insert(
                    start_id.as_str().to_string(),
                    body_match.as_str().to_string(),
                );
            }
        }
    }

    if preserved_blocks.is_empty() {
        return new_generated.to_string();
    }

    let mut result = new_generated.to_string();
    let mut remaining_to_insert = preserved_blocks.clone();

    // Replace corresponding blocks in new_generated with existing preserved blocks
    result = block_re
        .replace_all(&result, |caps: &regex::Captures| {
            let start_id = &caps[1];
            let end_id = &caps[3];
            if start_id == end_id {
                if let Some(preserved_body) = preserved_blocks.get(start_id) {
                    remaining_to_insert.remove(start_id);
                    return format!(
                        "<!-- EXORD:PROTECTED:{start_id}:START -->{preserved_body}<!-- EXORD:PROTECTED:{start_id}:END -->"
                    );
                }
            }
            caps[0].to_string()
        })
        .to_string();

    // If any protected block existed previously but was missing in new_generated, append it
    for (id, body) in remaining_to_insert {
        result.push_str(&format!(
            "\n\n<!-- EXORD:PROTECTED:{id}:START -->{body}<!-- EXORD:PROTECTED:{id}:END -->"
        ));
    }

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_protected_blocks_survive_refresh() {
        let existing = r#"
<!-- EXORD:AUTO:START -->
## Old Purpose & Stack
Old content here.
<!-- EXORD:AUTO:END -->

<!-- EXORD:PROTECTED:RULES:START -->
## Coding Conventions & Rules
- Never use unwraps in production!
- Custom rule: strictly use i18n for all strings.
<!-- EXORD:PROTECTED:RULES:END -->

<!-- EXORD:PROTECTED:GLOSSARY:START -->
## Domain Glossary (PL/EN)
- Pomysł -> Idea
<!-- EXORD:PROTECTED:GLOSSARY:END -->
"#;

        let new_generated = r#"
<!-- EXORD:AUTO:START -->
## Purpose & Stack
- Tech Stack: Rust, Tauri, React.
## Architecture & Key Paths
- src/ and src-tauri/
<!-- EXORD:AUTO:END -->

<!-- EXORD:PROTECTED:RULES:START -->
## Coding Conventions & Rules
(Default template rules)
<!-- EXORD:PROTECTED:RULES:END -->

<!-- EXORD:PROTECTED:GLOSSARY:START -->
## Domain Glossary (PL/EN)
(Default glossary)
<!-- EXORD:PROTECTED:GLOSSARY:END -->
"#;

        let merged = audit_or_refresh_start_prompt(existing, new_generated);

        // Verify that AUTO block got updated
        assert!(merged.contains("Tech Stack: Rust, Tauri, React."));
        assert!(!merged.contains("Old content here."));

        // Verify that user-edited PROTECTED blocks were preserved
        assert!(merged.contains("- Never use unwraps in production!"));
        assert!(merged.contains("- Custom rule: strictly use i18n for all strings."));
        assert!(merged.contains("- Pomysł -> Idea"));
        assert!(!merged.contains("(Default template rules)"));
        assert!(!merged.contains("(Default glossary)"));
    }
}
