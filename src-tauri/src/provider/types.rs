use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatCompletionRequest {
    pub model: String,
    pub messages: Vec<ChatMessage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub temperature: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatResponseMessage {
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub content: Option<serde_json::Value>,
    #[serde(default)]
    pub reasoning: Option<String>,
    #[serde(default)]
    pub refusal: Option<String>,
}

impl ChatResponseMessage {
    pub fn extract_text(&self) -> Option<String> {
        match &self.content {
            Some(serde_json::Value::String(s)) => {
                if s.trim().is_empty() {
                    None
                } else {
                    Some(s.clone())
                }
            }
            Some(serde_json::Value::Array(parts)) => {
                let mut combined = String::new();
                for part in parts {
                    if let Some(text) = part.get("text").and_then(|v| v.as_str()) {
                        combined.push_str(text);
                    }
                }
                if combined.trim().is_empty() {
                    None
                } else {
                    Some(combined)
                }
            }
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatChoice {
    pub index: usize,
    pub message: ChatResponseMessage,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatCompletionResponse {
    #[serde(default)]
    pub id: Option<String>,
    pub choices: Vec<ChatChoice>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PromptCandidate {
    pub id: String,
    pub prompt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SharpenResponse {
    #[serde(default = "default_detected_language")]
    pub detected_language: String,
    #[serde(default = "default_input_kind")]
    pub input_kind: String,
    #[serde(default = "default_task_type")]
    pub task_type: String,
    #[serde(default = "default_complexity")]
    pub complexity: String,
    #[serde(default = "default_intervention")]
    pub intervention: String,
    #[serde(default)]
    pub already_good: bool,
    #[serde(default = "default_recommended_variant")]
    pub recommended_variant: String,
    pub candidates: Vec<PromptCandidate>,
    /// Candidates with redaction placeholders still in place (e.g. `[API_KEY_1]`).
    /// Filled by the backend only when something was masked; empty otherwise.
    #[serde(default)]
    pub masked_candidates: Vec<PromptCandidate>,
    #[serde(default)]
    pub files_referenced: Vec<String>,
    #[serde(default)]
    pub assumptions: Vec<String>,
    #[serde(default)]
    pub unverified: Vec<String>,
    #[serde(default)]
    pub risk_flags: Vec<String>,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub active_project: Option<String>,
    #[serde(default)]
    pub context_files: Vec<String>,
    #[serde(default)]
    pub redaction_summary: Option<crate::security::redactor::RedactionSummary>,
}

fn default_detected_language() -> String {
    "en".to_string()
}
fn default_input_kind() -> String {
    "prompt".to_string()
}
fn default_task_type() -> String {
    "other".to_string()
}
fn default_complexity() -> String {
    "small".to_string()
}
fn default_intervention() -> String {
    "light".to_string()
}
fn default_recommended_variant() -> String {
    "balanced".to_string()
}
