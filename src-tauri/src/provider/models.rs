use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, thiserror::Error)]
#[serde(tag = "code", content = "message")]
pub enum ModelListError {
    #[error("No API key configured")]
    NoKey,
    #[error("Network error: {0}")]
    Network(String),
    #[error("Unauthorized: invalid API key")]
    Unauthorized,
    #[error("Rate limited by provider")]
    RateLimited,
    #[error("Provider does not support models endpoint")]
    Unsupported,
}

impl From<reqwest::Error> for ModelListError {
    fn from(err: reqwest::Error) -> Self {
        if let Some(status) = err.status() {
            if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
                return ModelListError::Unauthorized;
            }
            if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
                return ModelListError::RateLimited;
            }
            if status == reqwest::StatusCode::NOT_FOUND || status == reqwest::StatusCode::METHOD_NOT_ALLOWED {
                return ModelListError::Unsupported;
            }
        }
        ModelListError::Network(err.to_string())
    }
}

pub const ANTHROPIC_BASE_URL: &str = "https://api.anthropic.com/v1";

/// Anthropic's chat endpoint accepts `Authorization: Bearer`, its own endpoints (such as
/// `/models`) want `x-api-key` and a version header.
pub(crate) fn with_auth_headers(
    req: reqwest::RequestBuilder,
    base_url: &str,
    api_key: &str,
) -> reqwest::RequestBuilder {
    if base_url.trim_end_matches('/') == ANTHROPIC_BASE_URL {
        req.header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01")
    } else {
        let auth_header = zeroize::Zeroizing::new(format!("Bearer {api_key}"));
        req.header("Authorization", auth_header.as_str())
    }
}

pub fn get_provider_base_url(provider_id: &str, custom_url: &str) -> Result<String, ModelListError> {
    match provider_id {
        "openrouter" => Ok("https://openrouter.ai/api/v1".to_string()),
        "openai" => Ok("https://api.openai.com/v1".to_string()),
        "gemini" => Ok("https://generativelanguage.googleapis.com/v1beta/openai".to_string()),
        "groq" => Ok("https://api.groq.com/openai/v1".to_string()),
        "mistral" => Ok("https://api.mistral.ai/v1".to_string()),
        "deepseek" => Ok("https://api.deepseek.com/v1".to_string()),
        "together" => Ok("https://api.together.xyz/v1".to_string()),
        "ollama" => Ok("http://localhost:11434/v1".to_string()),
        "lmstudio" => Ok("http://localhost:1234/v1".to_string()),
        "custom" => {
            let trimmed = custom_url.trim();
            if trimmed.is_empty() {
                Err(ModelListError::Network("Custom URL is empty".to_string()))
            } else {
                Ok(trimmed.to_string())
            }
        }
        "anthropic" => Ok(ANTHROPIC_BASE_URL.to_string()),
        _ => Err(ModelListError::Unsupported),
    }
}

pub async fn fetch_models_from_url(
    client: &reqwest::Client,
    base_url: &str,
    api_key: Option<&str>,
) -> Result<Vec<String>, ModelListError> {
    let url = format!("{}/models", base_url.trim_end_matches('/'));
    let mut req = client.get(&url);

    if let Some(key) = api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            req = with_auth_headers(req, base_url, trimmed);
        }
    }

    let response = req.send().await?;
    let status = response.status();

    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(ModelListError::Unauthorized);
    }
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(ModelListError::RateLimited);
    }
    if status == reqwest::StatusCode::NOT_FOUND || status == reqwest::StatusCode::METHOD_NOT_ALLOWED {
        return Err(ModelListError::Unsupported);
    }
    if !status.is_success() {
        return Err(ModelListError::Network(format!("HTTP error {status}")));
    }

    let body = response
        .text()
        .await
        .map_err(|e| ModelListError::Network(e.to_string()))?;

    let json: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| ModelListError::Network(format!("Malformed JSON response: {e}")))?;

    let data = json
        .get("data")
        .and_then(|d| d.as_array())
        .ok_or_else(|| ModelListError::Network("Missing 'data' array in response".to_string()))?;

    let mut ids: Vec<String> = data
        .iter()
        .filter_map(|item| {
            item.get("id")
                .and_then(|id| id.as_str())
                .map(|s| s.to_string())
        })
        .collect();

    ids.sort();
    ids.dedup();
    Ok(ids)
}

#[tauri::command]
pub async fn list_models(
    app: AppHandle,
    provider_id: String,
    custom_url: Option<String>,
    api_key: Option<String>,
    profile_id: Option<String>,
) -> Result<Vec<String>, ModelListError> {
    let settings = crate::commands::settings::get_settings(app)
        .await
        .map_err(|e| ModelListError::Network(format!("Failed to read settings: {e}")))?;

    let effective_custom_url = custom_url
        .filter(|u| !u.trim().is_empty())
        .unwrap_or(settings.custom_url);
    let base_url = get_provider_base_url(&provider_id, &effective_custom_url)?;

    let is_local = provider_id == "ollama" || provider_id == "lmstudio";
    let resolved_key = if is_local {
        None
    } else if let Some(inline_key) = api_key.filter(|k| !k.trim().is_empty()) {
        Some(zeroize::Zeroizing::new(inline_key))
    } else {
        let scope_id =
            crate::keyring::scoped_provider_id(&provider_id, profile_id.as_deref());
        let allow_legacy = !provider_id.eq_ignore_ascii_case("custom") || profile_id.is_none();
        let pid = provider_id.clone();
        match tokio::task::spawn_blocking(move || {
            let scoped_res = crate::keyring::get_key_for_provider(&scope_id);
            if scoped_res.is_ok() {
                scoped_res
            } else if allow_legacy {
                crate::keyring::get_key_for_provider(&pid)
            } else {
                scoped_res
            }
        })
        .await
        {
            Ok(Ok(k)) if !k.trim().is_empty() => Some(k),
            _ => return Err(ModelListError::NoKey),
        }
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| ModelListError::Network(e.to_string()))?;

    fetch_models_from_url(
        &client,
        &base_url,
        resolved_key.as_deref().map(|s| s.as_str()),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{header, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    fn make_test_client() -> reqwest::Client {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap()
    }

    #[tokio::test]
    async fn test_models_success() {
        let server = MockServer::start().await;

        let response_body = serde_json::json!({
            "object": "list",
            "data": [
                { "id": "model-zeta", "object": "model" },
                { "id": "model-alpha", "object": "model" },
                { "id": "model-beta", "object": "model" },
                { "id": "model-alpha", "object": "model" } // duplicate to test dedup
            ]
        });

        Mock::given(method("GET"))
            .and(path("/models"))
            .and(header("Authorization", "Bearer test-secret-key"))
            .respond_with(ResponseTemplate::new(200).set_body_json(response_body))
            .mount(&server)
            .await;

        let client = make_test_client();
        let result = fetch_models_from_url(&client, &server.uri(), Some("test-secret-key")).await;

        assert!(result.is_ok());
        let ids = result.unwrap();
        assert_eq!(ids, vec!["model-alpha", "model-beta", "model-zeta"]);
    }

    #[tokio::test]
    async fn test_models_401_unauthorized() {
        let server = MockServer::start().await;

        Mock::given(method("GET"))
            .and(path("/models"))
            .respond_with(ResponseTemplate::new(401))
            .mount(&server)
            .await;

        let client = make_test_client();
        let result = fetch_models_from_url(&client, &server.uri(), Some("bad-key")).await;

        assert_eq!(result, Err(ModelListError::Unauthorized));
    }

    #[tokio::test]
    async fn test_models_429_ratelimited() {
        let server = MockServer::start().await;

        Mock::given(method("GET"))
            .and(path("/models"))
            .respond_with(ResponseTemplate::new(429))
            .mount(&server)
            .await;

        let client = make_test_client();
        let result = fetch_models_from_url(&client, &server.uri(), Some("key")).await;

        assert_eq!(result, Err(ModelListError::RateLimited));
    }

    #[tokio::test]
    async fn test_models_malformed_json() {
        let server = MockServer::start().await;

        Mock::given(method("GET"))
            .and(path("/models"))
            .respond_with(ResponseTemplate::new(200).set_body_string("not valid json {"))
            .mount(&server)
            .await;

        let client = make_test_client();
        let result = fetch_models_from_url(&client, &server.uri(), Some("key")).await;

        match result {
            Err(ModelListError::Network(msg)) => {
                assert!(msg.contains("Malformed JSON"));
            }
            other => panic!("Expected Network error with Malformed JSON, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn test_models_missing_data() {
        let server = MockServer::start().await;

        let response_body = serde_json::json!({
            "models": [
                { "id": "m1" }
            ]
        });

        Mock::given(method("GET"))
            .and(path("/models"))
            .respond_with(ResponseTemplate::new(200).set_body_json(response_body))
            .mount(&server)
            .await;

        let client = make_test_client();
        let result = fetch_models_from_url(&client, &server.uri(), Some("key")).await;

        match result {
            Err(ModelListError::Network(msg)) => {
                assert!(msg.contains("Missing 'data' array"));
            }
            other => panic!("Expected Network error with Missing 'data' array, got {other:?}"),
        }
    }

    #[test]
    fn test_provider_base_urls() {
        assert_eq!(
            get_provider_base_url("openrouter", "").unwrap(),
            "https://openrouter.ai/api/v1"
        );
        assert_eq!(
            get_provider_base_url("ollama", "").unwrap(),
            "http://localhost:11434/v1"
        );
        assert_eq!(
            get_provider_base_url("custom", "https://my-proxy.com/v1").unwrap(),
            "https://my-proxy.com/v1"
        );
        assert_eq!(
            get_provider_base_url("anthropic", "").unwrap(),
            "https://api.anthropic.com/v1"
        );
        assert_eq!(
            get_provider_base_url("unknown", ""),
            Err(ModelListError::Unsupported)
        );
    }

    #[test]
    fn test_auth_headers_follow_the_endpoint() {
        let client = reqwest::Client::new();
        let build = |base: &str| {
            with_auth_headers(client.get(format!("{base}/models")), base, "k")
                .build()
                .unwrap()
        };

        let anthropic = build(ANTHROPIC_BASE_URL);
        assert_eq!(anthropic.headers()["x-api-key"], "k");
        assert!(anthropic.headers().contains_key("anthropic-version"));
        assert!(!anthropic.headers().contains_key("authorization"));

        let other = build("https://api.openai.com/v1");
        assert_eq!(other.headers()["authorization"], "Bearer k");
        assert!(!other.headers().contains_key("x-api-key"));
    }
}
