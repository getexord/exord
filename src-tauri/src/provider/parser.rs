use crate::provider::error::ProviderError;
use crate::provider::types::SharpenResponse;

pub fn extract_and_parse_json(text: &str) -> Result<SharpenResponse, ProviderError> {
    let trimmed = text.trim();

    let validate_non_empty = |res: SharpenResponse| -> Result<SharpenResponse, ProviderError> {
        if res.candidates.is_empty() || res.candidates.iter().all(|c| c.prompt.trim().is_empty()) {
            return Err(ProviderError::JsonParseError(
                "Model response contained no prompt candidates".to_string(),
            ));
        }
        Ok(res)
    };

    // 1. Direct parse attempt
    if let Ok(res) = serde_json::from_str::<SharpenResponse>(trimmed) {
        return validate_non_empty(res);
    }

    // 2. Extract from each paired markdown code fence in order
    for extracted in extract_markdown_fences(trimmed) {
        if let Ok(res) = serde_json::from_str::<SharpenResponse>(extracted.trim()) {
            return validate_non_empty(res);
        }
    }

    // 3. Scan balanced `{ ... }` objects (respecting JSON string literals)
    for candidate in extract_balanced_json_objects(trimmed) {
        if let Ok(res) = serde_json::from_str::<SharpenResponse>(candidate) {
            return validate_non_empty(res);
        }
    }

    // 4. Legacy fallback: first '{' to last '}'
    if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if start < end {
            let candidate = &trimmed[start..=end];
            if let Ok(res) = serde_json::from_str::<SharpenResponse>(candidate) {
                return validate_non_empty(res);
            }
        }
    }

    Err(ProviderError::JsonParseError(
        "Could not parse valid SharpenResponse JSON from model output".to_string(),
    ))
}

fn extract_markdown_fences(text: &str) -> Vec<&str> {
    let mut blocks = Vec::new();
    let mut offset = 0usize;

    while let Some(rel_start) = text[offset..].find("```") {
        let fence_start = offset + rel_start + 3;
        let Some(nl) = text[fence_start..].find('\n') else {
            break;
        };
        let body_start = fence_start + nl + 1;
        // Find the next closing ``` on its own or following content
        if let Some(rel_end) = text[body_start..].find("```") {
            let body_end = body_start + rel_end;
            blocks.push(&text[body_start..body_end]);
            offset = body_end + 3;
        } else {
            break;
        }
    }

    blocks
}

fn extract_balanced_json_objects(text: &str) -> Vec<&str> {
    let mut objects = Vec::new();
    let bytes = text.as_bytes();
    let mut i = 0usize;

    while i < bytes.len() {
        if bytes[i] == b'{' {
            let start = i;
            let mut depth = 0usize;
            let mut in_string = false;
            let mut escaped = false;
            let mut j = i;

            while j < bytes.len() {
                let b = bytes[j];
                if in_string {
                    if escaped {
                        escaped = false;
                    } else if b == b'\\' {
                        escaped = true;
                    } else if b == b'"' {
                        in_string = false;
                    }
                } else {
                    match b {
                        b'"' => in_string = true,
                        b'{' => depth += 1,
                        b'}' => {
                            depth = depth.saturating_sub(1);
                            if depth == 0 {
                                objects.push(&text[start..=j]);
                                i = j;
                                break;
                            }
                        }
                        _ => {}
                    }
                }
                j += 1;
            }
        }
        i += 1;
    }

    objects
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_clean_json() {
        let json = r#"{
            "detected_language": "en",
            "input_kind": "prompt",
            "task_type": "bugfix",
            "complexity": "small",
            "intervention": "light",
            "already_good": false,
            "recommended_variant": "balanced",
            "candidates": [{"id": "balanced", "prompt": "Fix bug in auth"}],
            "files_referenced": ["src/auth.ts"],
            "assumptions": [],
            "unverified": [],
            "risk_flags": [],
            "notes": ""
        }"#;

        let res = extract_and_parse_json(json).expect("Expected clean parse");
        assert_eq!(res.detected_language, "en");
        assert_eq!(res.candidates.len(), 1);
        assert_eq!(res.candidates[0].id, "balanced");
    }

    #[test]
    fn test_parse_with_surrounding_text_and_markdown() {
        let text = r#"Here is your rewritten prompt:
```json
{
    "detected_language": "pl",
    "input_kind": "prompt",
    "task_type": "feature",
    "complexity": "medium",
    "intervention": "full",
    "already_good": false,
    "recommended_variant": "balanced",
    "candidates": [{"id": "balanced", "prompt": "Dodaj nową funkcję"}],
    "files_referenced": [],
    "assumptions": ["Złożoność średnia"],
    "unverified": [],
    "risk_flags": [],
    "notes": "Wygenerowano"
}
```
Hope this helps!"#;

        let res = extract_and_parse_json(text).expect("Expected markdown extraction to succeed");
        assert_eq!(res.detected_language, "pl");
        assert_eq!(res.candidates[0].prompt, "Dodaj nową funkcję");
    }

    #[test]
    fn test_parse_invalid_json() {
        let text = "This is not json at all { invalid json: 123 }";
        let err = extract_and_parse_json(text).unwrap_err();
        match err {
            ProviderError::JsonParseError(_) => (),
            _ => panic!("Expected JsonParseError"),
        }
    }

    #[test]
    fn test_parse_multiple_markdown_fences_and_reject_empty_candidates() {
        let text_with_trailing_fence = r#"Here is the JSON:
```json
{
    "detected_language": "en",
    "input_kind": "prompt",
    "task_type": "bugfix",
    "complexity": "small",
    "intervention": "light",
    "already_good": false,
    "recommended_variant": "balanced",
    "candidates": [{"id": "balanced", "prompt": "Fix auth bug"}]
}
```
And here is an example command:
```bash
echo "{ignored: true}"
```"#;
        let parsed = extract_and_parse_json(text_with_trailing_fence)
            .expect("Paired fence parsing should ignore trailing code block");
        assert_eq!(parsed.candidates[0].prompt, "Fix auth bug");

        let empty_candidates = r#"{"candidates": []}"#;
        assert!(matches!(
            extract_and_parse_json(empty_candidates),
            Err(ProviderError::JsonParseError(_))
        ));
    }
}
