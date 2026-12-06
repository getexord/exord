use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error, Serialize, Clone, PartialEq, Eq)]
#[serde(tag = "type", content = "message")]
pub enum ProviderError {
    #[error("No API key configured in credential store")]
    MissingApiKey,

    #[error("Keyring access failed: {0}")]
    KeyringError(String),

    #[error("Network connection error: {0}")]
    Network(String),

    #[error("Request timed out")]
    Timeout,

    #[error("Rate limited (HTTP 429)")]
    RateLimited,

    #[error("Unauthorized or forbidden (HTTP 401/403): {0}")]
    Unauthorized(String),

    #[error("HTTP error: status {status} ({message})")]
    HttpError { status: u16, message: String },

    #[error("Failed to parse model response: {0}")]
    JsonParseError(String),

    #[error("Model returned an empty response")]
    EmptyResponse,

    #[error("Fallback model failed: {0}")]
    FallbackFailed(String),
}
