use crate::keyring::KeyStatus;
use crate::provider::error::ProviderError;
use crate::provider::parser::extract_and_parse_json;
use crate::provider::types::{
    ChatCompletionRequest, ChatCompletionResponse, ChatMessage, SharpenResponse,
};
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

static KEY_COOLDOWNS: OnceLock<Mutex<HashMap<(u64, String), Instant>>> = OnceLock::new();

fn get_cooldown_map() -> &'static Mutex<HashMap<(u64, String), Instant>> {
    KEY_COOLDOWNS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn hash_secret_key(secret: &str) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    secret.trim().hash(&mut hasher);
    hasher.finish()
}

pub fn record_key_cooldown_for_model(secret: &str, model: &str, duration: Duration) {
    let h = hash_secret_key(secret);
    let until = Instant::now() + duration;
    if let Ok(mut map) = get_cooldown_map().lock() {
        map.insert((h, model.trim().to_string()), until);
    }
}

pub fn record_key_cooldown(secret: &str, duration: Duration) {
    record_key_cooldown_for_model(secret, "", duration);
}

pub fn is_key_on_cooldown_for_model(secret: &str, model: &str) -> bool {
    let h = hash_secret_key(secret);
    let now = Instant::now();
    if let Ok(mut map) = get_cooldown_map().lock() {
        for key in [(h, model.trim().to_string()), (h, String::new())] {
            if let Some(&until) = map.get(&key) {
                if now < until {
                    return true;
                }
                map.remove(&key);
            }
        }
    }
    false
}

pub fn is_key_on_cooldown(secret: &str) -> bool {
    is_key_on_cooldown_for_model(secret, "")
}

pub fn clear_key_cooldown(secret: &str) {
    let h = hash_secret_key(secret);
    if let Ok(mut map) = get_cooldown_map().lock() {
        map.retain(|(k_hash, _), _| *k_hash != h);
    }
}

#[derive(Debug, Clone)]
pub struct PoolKey {
    pub id: Option<String>,
    pub secret: Zeroizing<String>,
}

impl PoolKey {
    pub fn new(id: Option<String>, secret: Zeroizing<String>) -> Self {
        Self { id, secret }
    }
}

impl From<&str> for PoolKey {
    fn from(s: &str) -> Self {
        Self {
            id: None,
            secret: Zeroizing::new(s.to_string()),
        }
    }
}

impl From<String> for PoolKey {
    fn from(s: String) -> Self {
        Self {
            id: None,
            secret: Zeroizing::new(s),
        }
    }
}

impl From<&String> for PoolKey {
    fn from(s: &String) -> Self {
        Self {
            id: None,
            secret: Zeroizing::new(s.clone()),
        }
    }
}

impl From<Zeroizing<String>> for PoolKey {
    fn from(s: Zeroizing<String>) -> Self {
        Self { id: None, secret: s }
    }
}

impl From<&Zeroizing<String>> for PoolKey {
    fn from(s: &Zeroizing<String>) -> Self {
        Self {
            id: None,
            secret: s.clone(),
        }
    }
}

/// Rewriting should stay close to the original, so a low temperature where it is allowed.
const SHARPEN_TEMPERATURE: f32 = 0.2;

static FIXED_TEMPERATURE_MODELS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

fn fixed_temperature_models() -> &'static Mutex<HashSet<String>> {
    FIXED_TEMPERATURE_MODELS.get_or_init(|| Mutex::new(HashSet::new()))
}

/// The temperature to send, or `None` for models that answer HTTP 400 to any custom value:
/// current Claude models, OpenAI reasoning models and those that refused it in this session.
fn temperature_for(model: &str) -> Option<f32> {
    let lower = model.trim().to_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    let is_fixed = name.contains("claude")
        || ["gpt-5", "o1", "o3", "o4"]
            .iter()
            .any(|family| name.starts_with(family))
        || fixed_temperature_models()
            .lock()
            .map_or(false, |models| models.contains(&lower));
    (!is_fixed).then_some(SHARPEN_TEMPERATURE)
}

fn remember_fixed_temperature(model: &str) {
    if let Ok(mut models) = fixed_temperature_models().lock() {
        models.insert(model.trim().to_lowercase());
    }
}

static SHARED_HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

/// One client for the whole app: it keeps connections open, so the next prompt skips the
/// TCP and TLS handshake. It has no default timeout, every request sets its own.
pub fn shared_http_client() -> Result<reqwest::Client, ProviderError> {
    if let Some(client) = SHARED_HTTP_CLIENT.get() {
        return Ok(client.clone());
    }
    let client = reqwest::Client::builder()
        .build()
        .map_err(|e| ProviderError::Network(format!("Failed to build HTTP client: {e}")))?;
    Ok(SHARED_HTTP_CLIENT.get_or_init(|| client).clone())
}

enum AttemptError {
    RateLimited(Duration),
    Unauthorized { status: u16, message: String },
    Other(ProviderError),
}

#[derive(Debug, Clone)]
pub struct FailoverProviderTarget {
    pub provider_id: String,
    pub base_url: String,
    pub primary_model: String,
    pub fallback_model: Option<String>,
    pub keys: Vec<PoolKey>,
}

fn should_failover_single_key_model(err: &ProviderError) -> bool {
    matches!(
        err,
        ProviderError::RateLimited
            | ProviderError::Unauthorized(_)
            | ProviderError::Timeout
            | ProviderError::Network(_)
    ) || matches!(err, ProviderError::HttpError { status, .. } if (500..=599).contains(status))
}

fn parse_retry_after(headers: &HeaderMap) -> Duration {
    const DEFAULT_COOLDOWN_SECS: u64 = 60;
    const MAX_COOLDOWN_SECS: u64 = 300;

    if let Some(val) = headers.get("retry-after").and_then(|h| h.to_str().ok()) {
        if let Ok(secs) = val.trim().parse::<u64>() {
            return Duration::from_secs(secs.clamp(1, MAX_COOLDOWN_SECS));
        }
    }
    Duration::from_secs(DEFAULT_COOLDOWN_SECS)
}

fn extract_bounded_error_message(status: u16, body: &str) -> String {
    if let Ok(json) = serde_json::from_str::<serde_json::Value>(body) {
        if let Some(msg) = json
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .or_else(|| json.get("message").and_then(|m| m.as_str()))
        {
            let trimmed = msg.trim();
            if !trimmed.is_empty() {
                let capped: String = trimmed.chars().take(240).collect();
                return format!("HTTP {status}: {capped}");
            }
        }
    }
    let trimmed = body.trim();
    if trimmed.is_empty() {
        format!("Provider returned HTTP status {status}")
    } else {
        let capped: String = trimmed.chars().take(240).collect();
        format!("HTTP {status}: {capped}")
    }
}

#[derive(Debug, Clone)]
pub struct ProviderConfig {
    pub base_url: String,
    pub primary_model: String,
    pub fallback_model: Option<String>,
    pub timeout: Duration,
}

impl Default for ProviderConfig {
    fn default() -> Self {
        Self {
            base_url: "https://openrouter.ai/api/v1".to_string(),
            primary_model: "anthropic/claude-sonnet-5.5".to_string(),
            fallback_model: None,
            timeout: Duration::from_secs(30),
        }
    }
}

pub struct ProviderClient {
    config: ProviderConfig,
    http_client: reqwest::Client,
}

impl ProviderClient {
    pub fn new(config: ProviderConfig) -> Result<Self, ProviderError> {
        let http_client = reqwest::Client::builder()
            .timeout(config.timeout)
            .build()
            .map_err(|e| ProviderError::Network(format!("Failed to build HTTP client: {e}")))?;

        Ok(Self::with_http_client(config, http_client))
    }

    /// Uses an existing HTTP client, see `shared_http_client`.
    pub fn with_http_client(config: ProviderConfig, http_client: reqwest::Client) -> Self {
        Self {
            config,
            http_client,
        }
    }

    async fn send_chat_request(
        &self,
        endpoint: &str,
        headers: &HeaderMap,
        payload: &ChatCompletionRequest,
        timeout: Duration,
    ) -> Result<reqwest::Response, AttemptError> {
        self.http_client
            .post(endpoint)
            .timeout(timeout)
            .headers(headers.clone())
            .json(payload)
            .send()
            .await
            .map_err(|e| {
                AttemptError::Other(if e.is_timeout() {
                    ProviderError::Timeout
                } else {
                    ProviderError::Network(e.to_string())
                })
            })
    }

    async fn execute_single_attempt(
        &self,
        model: &str,
        messages: &[ChatMessage],
        api_key: &str,
        timeout: Duration,
    ) -> Result<String, AttemptError> {
        let endpoint = format!("{}/chat/completions", self.config.base_url.trim_end_matches('/'));

        let mut headers = HeaderMap::new();
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        let auth_header = Zeroizing::new(format!("Bearer {}", api_key.trim()));
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&auth_header).map_err(|_| {
                AttemptError::Other(ProviderError::KeyringError(
                    "Invalid characters in API key".into(),
                ))
            })?,
        );
        headers.insert(
            "HTTP-Referer",
            HeaderValue::from_static("https://getexord.xyz"),
        );
        headers.insert("X-Title", HeaderValue::from_static("Exord"));

        let mut payload = ChatCompletionRequest {
            model: model.to_string(),
            messages: messages.to_vec(),
            temperature: temperature_for(model),
        };

        let started = Instant::now();
        let mut res = self
            .send_chat_request(&endpoint, &headers, &payload, timeout)
            .await?;
        let mut status = res.status().as_u16();

        if status == 400 && payload.temperature.is_some() {
            let body = res.text().await.unwrap_or_default();
            if !body.to_lowercase().contains("temperature") {
                return Err(AttemptError::Other(ProviderError::HttpError {
                    status,
                    message: extract_bounded_error_message(status, &body),
                }));
            }
            remember_fixed_temperature(model);
            payload.temperature = None;
            res = self
                .send_chat_request(
                    &endpoint,
                    &headers,
                    &payload,
                    timeout.saturating_sub(started.elapsed()),
                )
                .await?;
            status = res.status().as_u16();
        }

        if status == 429 {
            let cooldown = parse_retry_after(res.headers());
            return Err(AttemptError::RateLimited(cooldown));
        }

        if status == 401 || status == 403 {
            let body = res.text().await.unwrap_or_default();
            return Err(AttemptError::Unauthorized {
                status,
                message: extract_bounded_error_message(status, &body),
            });
        }

        if !(200..300).contains(&status) {
            let body = res.text().await.unwrap_or_default();
            return Err(AttemptError::Other(ProviderError::HttpError {
                status,
                message: extract_bounded_error_message(status, &body),
            }));
        }

        let completion: ChatCompletionResponse = res.json().await.map_err(|e| {
            AttemptError::Other(ProviderError::Network(format!(
                "Failed to parse response body: {e}"
            )))
        })?;

        let choice = completion
            .choices
            .into_iter()
            .next()
            .ok_or(AttemptError::Other(ProviderError::EmptyResponse))?;

        if let Some(text) = choice.message.extract_text() {
            Ok(text)
        } else if let Some(refusal) = choice.message.refusal {
            Err(AttemptError::Other(ProviderError::HttpError {
                status: 400,
                message: refusal,
            }))
        } else {
            Err(AttemptError::Other(ProviderError::EmptyResponse))
        }
    }

    /// Internal single-key request execution with 429 retry (used by `complete_prompt` / `complete_text`).
    async fn execute_chat_request(
        &self,
        model: &str,
        messages: Vec<ChatMessage>,
        api_key: &str,
    ) -> Result<String, ProviderError> {
        let mut res = self
            .execute_single_attempt(model, &messages, api_key, self.config.timeout)
            .await;

        if let Err(AttemptError::RateLimited(_)) = res {
            tokio::time::sleep(Duration::from_millis(1000)).await;
            res = self
                .execute_single_attempt(model, &messages, api_key, self.config.timeout)
                .await;
        }

        match res {
            Ok(text) => Ok(text),
            Err(AttemptError::RateLimited(_)) => Err(ProviderError::RateLimited),
            Err(AttemptError::Unauthorized { message, .. }) => {
                Err(ProviderError::Unauthorized(message))
            }
            Err(AttemptError::Other(err)) => Err(err),
        }
    }

    /// Sends a request with failover to fallback model on 429, 401/403, timeout, or 5xx, plus JSON parse retry
    pub async fn complete_prompt(
        &self,
        messages: Vec<ChatMessage>,
        api_key: &str,
    ) -> Result<SharpenResponse, ProviderError> {
        if api_key.trim().is_empty() {
            return Err(ProviderError::MissingApiKey);
        }

        let primary_result = self
            .execute_chat_request(&self.config.primary_model, messages.clone(), api_key)
            .await;

        let content = match primary_result {
            Ok(content) => content,
            Err(err) if should_failover_single_key_model(&err) => {
                if let Some(ref fallback) = self.config.fallback_model {
                    let fb = fallback.trim();
                    if !fb.is_empty() && fb != self.config.primary_model.trim() {
                        self.execute_chat_request(fb, messages.clone(), api_key)
                            .await
                            .map_err(|e| ProviderError::FallbackFailed(e.to_string()))?
                    } else {
                        return Err(err);
                    }
                } else {
                    return Err(err);
                }
            }
            Err(other) => return Err(other),
        };

        match extract_and_parse_json(&content) {
            Ok(parsed) => Ok(parsed),
            Err(ProviderError::JsonParseError(_)) => {
                let mut retry_messages = messages;
                retry_messages.push(ChatMessage {
                    role: "assistant".to_string(),
                    content,
                });
                retry_messages.push(ChatMessage {
                    role: "user".to_string(),
                    content: "Your previous response was not valid JSON. Return ONLY the single JSON object matching the schema with no surrounding text or markdown formatting.".to_string(),
                });

                let retry_content = self
                    .execute_chat_request(&self.config.primary_model, retry_messages, api_key)
                    .await?;

                extract_and_parse_json(&retry_content)
            }
            Err(e) => Err(e),
        }
    }

    fn persist_key_status(key: &PoolKey, status: KeyStatus) {
        if let Some(ref id) = key.id {
            let id_owned = id.clone();
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                handle.spawn_blocking(move || {
                    let _ = crate::keyring::update_key_status(&id_owned, status);
                });
            }
        }
    }

    async fn try_model_on_key_with_json_retry(
        &self,
        model: &str,
        messages: &[ChatMessage],
        key: &PoolKey,
        deadline: Instant,
    ) -> Result<SharpenResponse, AttemptError> {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(AttemptError::Other(ProviderError::Timeout));
        }
        let content = self
            .execute_single_attempt(
                model,
                messages,
                &key.secret,
                remaining.min(self.config.timeout),
            )
            .await?;

        match extract_and_parse_json(&content) {
            Ok(parsed) => Ok(parsed),
            Err(ProviderError::JsonParseError(_)) => {
                let remaining_retry = deadline.saturating_duration_since(Instant::now());
                if remaining_retry.is_zero() {
                    return Err(AttemptError::Other(ProviderError::Timeout));
                }
                let mut retry_messages = messages.to_vec();
                retry_messages.push(ChatMessage {
                    role: "assistant".to_string(),
                    content,
                });
                retry_messages.push(ChatMessage {
                    role: "user".to_string(),
                    content: "Your previous response was not valid JSON. Return ONLY the single JSON object matching the schema with no surrounding text or markdown formatting.".to_string(),
                });
                let retry_content = self
                    .execute_single_attempt(
                        model,
                        &retry_messages,
                        &key.secret,
                        remaining_retry.min(self.config.timeout),
                    )
                    .await?;
                extract_and_parse_json(&retry_content).map_err(AttemptError::Other)
            }
            Err(err) => Err(AttemptError::Other(err)),
        }
    }

    async fn run_pool_core<T, F, Fut>(
        &self,
        keys: &[PoolKey],
        mut attempt_fn: F,
    ) -> Result<T, ProviderError>
    where
        F: FnMut(String, PoolKey, Instant) -> Fut,
        Fut: std::future::Future<Output = Result<T, AttemptError>>,
    {
        let active_keys: Vec<PoolKey> = keys
            .iter()
            .filter(|k| !k.secret.trim().is_empty())
            .cloned()
            .collect();
        if active_keys.is_empty() {
            return Err(ProviderError::MissingApiKey);
        }

        let distinct_fallback = self
            .config
            .fallback_model
            .as_deref()
            .map(str::trim)
            .filter(|f| !f.is_empty() && *f != self.config.primary_model.trim())
            .map(str::to_string);

        let budget_multiplier = if distinct_fallback.is_some() { 2 } else { 1 };
        let pool_deadline = Instant::now()
            + self
                .config
                .timeout
                .saturating_mul((active_keys.len() as u32 * budget_multiplier).clamp(2, 4))
                .max(Duration::from_millis(200));
        let mut unauthorized_401_indices: HashSet<usize> = HashSet::new();
        let mut last_error: Option<ProviderError> = None;

        // Pass 1: primary model across all non-cooled-down keys, rotating immediately on 429/401/403/timeout/5xx.
        for (idx, key) in active_keys.iter().enumerate() {
            if is_key_on_cooldown_for_model(&key.secret, &self.config.primary_model) {
                last_error.get_or_insert(ProviderError::RateLimited);
                continue;
            }
            if Instant::now() >= pool_deadline {
                for &u_idx in &unauthorized_401_indices {
                    Self::persist_key_status(&active_keys[u_idx], KeyStatus::Invalid);
                }
                return Err(ProviderError::Timeout);
            }

            match attempt_fn(self.config.primary_model.clone(), key.clone(), pool_deadline).await {
                Ok(res) => {
                    for &u_idx in &unauthorized_401_indices {
                        Self::persist_key_status(&active_keys[u_idx], KeyStatus::Invalid);
                    }
                    return Ok(res);
                }
                Err(AttemptError::Unauthorized { status, message }) => {
                    if status == 401 {
                        unauthorized_401_indices.insert(idx);
                    }
                    last_error = Some(ProviderError::Unauthorized(message));
                }
                Err(AttemptError::RateLimited(cooldown)) => {
                    record_key_cooldown_for_model(&key.secret, &self.config.primary_model, cooldown);
                    Self::persist_key_status(key, KeyStatus::RateLimited);
                    last_error = Some(ProviderError::RateLimited);
                }
                Err(AttemptError::Other(err)) => {
                    last_error = Some(err);
                }
            }
        }

        // Pass 2: fallback model (if configured and distinct).
        // Prefer keys that did not return 401 in Pass 1 first; fall back to 401 keys only if none remain/succeed.
        if let Some(ref fallback) = distinct_fallback {
            let candidate_order: Vec<usize> = (0..active_keys.len())
                .filter(|idx| !unauthorized_401_indices.contains(idx))
                .chain(
                    (0..active_keys.len())
                        .filter(|idx| unauthorized_401_indices.contains(idx)),
                )
                .collect();

            for idx in candidate_order {
                let key = &active_keys[idx];
                if is_key_on_cooldown_for_model(&key.secret, fallback) {
                    last_error.get_or_insert(ProviderError::RateLimited);
                    continue;
                }
                if Instant::now() >= pool_deadline {
                    for &u_idx in &unauthorized_401_indices {
                        Self::persist_key_status(&active_keys[u_idx], KeyStatus::Invalid);
                    }
                    return Err(ProviderError::Timeout);
                }

                match attempt_fn(fallback.clone(), key.clone(), pool_deadline).await {
                    Ok(res) => {
                        for &u_idx in &unauthorized_401_indices {
                            if u_idx != idx {
                                Self::persist_key_status(&active_keys[u_idx], KeyStatus::Invalid);
                            }
                        }
                        return Ok(res);
                    }
                    Err(AttemptError::Unauthorized { status, message }) => {
                        if status == 401 {
                            unauthorized_401_indices.insert(idx);
                        }
                        last_error = Some(ProviderError::Unauthorized(message));
                    }
                    Err(AttemptError::RateLimited(cooldown)) => {
                        record_key_cooldown_for_model(&key.secret, fallback, cooldown);
                        Self::persist_key_status(key, KeyStatus::RateLimited);
                        last_error = Some(ProviderError::RateLimited);
                    }
                    Err(AttemptError::Other(err)) => {
                        last_error = Some(err);
                    }
                }
            }
        }

        for &u_idx in &unauthorized_401_indices {
            Self::persist_key_status(&active_keys[u_idx], KeyStatus::Invalid);
        }

        Err(last_error.unwrap_or(ProviderError::RateLimited))
    }

    pub async fn complete_prompt_with_managed_pool(
        &self,
        messages: Vec<ChatMessage>,
        keys: &[PoolKey],
    ) -> Result<SharpenResponse, ProviderError> {
        self.run_pool_core(keys, |model, key, deadline| {
            let msgs = &messages;
            async move {
                self.try_model_on_key_with_json_retry(&model, msgs, &key, deadline)
                    .await
            }
        })
        .await
    }

    /// Sends a request with multi-key rotation on 429 rate limit or quota exhaustion,
    /// followed by fallback model rotation if all keys in the pool are exhausted.
    pub async fn complete_prompt_with_pool<S>(
        &self,
        messages: Vec<ChatMessage>,
        keys: &[S],
    ) -> Result<SharpenResponse, ProviderError>
    where
        for<'a> &'a S: Into<PoolKey>,
    {
        let pool_keys: Vec<PoolKey> = keys.iter().map(|k| k.into()).collect();
        self.complete_prompt_with_managed_pool(messages, &pool_keys)
            .await
    }

    /// Sends a request and returns the raw text content without JSON parsing
    pub async fn complete_text(
        &self,
        messages: Vec<ChatMessage>,
        api_key: &str,
    ) -> Result<String, ProviderError> {
        if api_key.trim().is_empty() {
            return Err(ProviderError::MissingApiKey);
        }

        let primary_result = self
            .execute_chat_request(&self.config.primary_model, messages.clone(), api_key)
            .await;

        match primary_result {
            Ok(content) => Ok(content),
            Err(ProviderError::RateLimited) => {
                if let Some(ref fallback) = self.config.fallback_model {
                    if fallback != &self.config.primary_model {
                        self.execute_chat_request(fallback, messages, api_key).await
                    } else {
                        Err(ProviderError::RateLimited)
                    }
                } else {
                    Err(ProviderError::RateLimited)
                }
            }
            Err(other) => Err(other),
        }
    }

    pub async fn complete_text_with_managed_pool(
        &self,
        messages: Vec<ChatMessage>,
        keys: &[PoolKey],
    ) -> Result<String, ProviderError> {
        self.run_pool_core(keys, |model, key, deadline| {
            let msgs = &messages;
            async move {
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    return Err(AttemptError::Other(ProviderError::Timeout));
                }
                self.execute_single_attempt(
                    &model,
                    msgs,
                    &key.secret,
                    remaining.min(self.config.timeout),
                )
                .await
            }
        })
        .await
    }

    /// Sends a text generation request with multi-key rotation on 429 rate limit or quota exhaustion
    pub async fn complete_text_with_pool<S>(
        &self,
        messages: Vec<ChatMessage>,
        keys: &[S],
    ) -> Result<String, ProviderError>
    where
        for<'a> &'a S: Into<PoolKey>,
    {
        let pool_keys: Vec<PoolKey> = keys.iter().map(|k| k.into()).collect();
        self.complete_text_with_managed_pool(messages, &pool_keys)
            .await
    }

    /// Performs a lightweight credential validation check against the configured provider
    pub async fn test_connection(
        &self,
        api_key: Option<&str>,
        provider_id: &str,
    ) -> Result<bool, String> {
        validate_provider_connection(
            &self.http_client,
            provider_id,
            &self.config.base_url,
            api_key,
        )
        .await
    }
}

/// Upper bound on providers tried for one request, however many profiles exist.
pub const MAX_FAILOVER_TARGETS: usize = 4;
/// The whole failover chain may use at most this many per-request timeouts.
const FAILOVER_BUDGET_MULTIPLIER: u32 = 3;

/// Routes a prompt request through an ordered list of configured provider targets
/// (active provider first, then remaining providers in order), trying Primary -> Fallback
/// models on each provider with its own provider-scoped key pool until one succeeds.
pub async fn complete_prompt_with_provider_failover(
    targets: &[FailoverProviderTarget],
    messages: Vec<ChatMessage>,
    timeout: Duration,
) -> Result<SharpenResponse, ProviderError> {
    let http_client = reqwest::Client::builder()
        .build()
        .map_err(|e| ProviderError::Network(format!("Failed to build HTTP client: {e}")))?;
    complete_prompt_with_provider_failover_using(&http_client, targets, messages, timeout).await
}

/// Same as `complete_prompt_with_provider_failover`, over an existing HTTP client.
pub async fn complete_prompt_with_provider_failover_using(
    http_client: &reqwest::Client,
    targets: &[FailoverProviderTarget],
    messages: Vec<ChatMessage>,
    timeout: Duration,
) -> Result<SharpenResponse, ProviderError> {
    let capped = &targets[..targets.len().min(MAX_FAILOVER_TARGETS)];
    let overall = timeout
        .saturating_mul(FAILOVER_BUDGET_MULTIPLIER)
        .max(Duration::from_millis(500));
    match tokio::time::timeout(
        overall,
        complete_with_failover_targets(http_client, capped, messages, timeout),
    )
    .await
    {
        Ok(result) => result,
        Err(_) => Err(ProviderError::Timeout),
    }
}

async fn complete_with_failover_targets(
    http_client: &reqwest::Client,
    targets: &[FailoverProviderTarget],
    messages: Vec<ChatMessage>,
    timeout: Duration,
) -> Result<SharpenResponse, ProviderError> {
    if targets.is_empty() {
        return Err(ProviderError::MissingApiKey);
    }

    let mut first_meaningful_error: Option<ProviderError> = None;
    let mut last_error: Option<ProviderError> = None;

    for target in targets {
        let config = ProviderConfig {
            base_url: target.base_url.clone(),
            primary_model: target.primary_model.clone(),
            fallback_model: target.fallback_model.clone(),
            timeout,
        };
        let client = ProviderClient::with_http_client(config, http_client.clone());

        match client
            .complete_prompt_with_managed_pool(messages.clone(), &target.keys)
            .await
        {
            Ok(response) => return Ok(response),
            Err(err) => {
                let is_config_gap = matches!(
                    err,
                    ProviderError::MissingApiKey | ProviderError::KeyringError(_)
                );
                if first_meaningful_error.is_none() && !is_config_gap {
                    first_meaningful_error = Some(err.clone());
                }
                last_error = Some(err);
            }
        }
    }

    Err(first_meaningful_error
        .or(last_error)
        .unwrap_or(ProviderError::MissingApiKey))
}

/// Performs a lightweight, non-billing credential validation check.
/// For OpenRouter, calls `GET /auth/key` (with standard headers HTTP-Referer and X-Title).
/// For other OpenAI-compatible providers, calls `GET /models`.
pub async fn validate_provider_connection(
    client: &reqwest::Client,
    provider_id: &str,
    base_url: &str,
    api_key: Option<&str>,
) -> Result<bool, String> {
    let is_local = provider_id == "ollama" || provider_id == "lmstudio";

    if !is_local && provider_id != "custom" {
        if api_key.map_or(true, |k| k.trim().is_empty()) {
            return Err("No API key configured for provider".to_string());
        }
    }

    let url = if provider_id == "openrouter" {
        format!("{}/auth/key", base_url.trim_end_matches('/'))
    } else {
        format!("{}/models", base_url.trim_end_matches('/'))
    };

    let mut req = client.get(&url);
    req = req.header("HTTP-Referer", "https://getexord.xyz");
    req = req.header("X-Title", "Exord");
    req = req.header("User-Agent", concat!("Exord/", env!("CARGO_PKG_VERSION")));

    if let Some(key) = api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            req = crate::provider::models::with_auth_headers(req, base_url, trimmed);
        }
    }

    let response = req.send().await.map_err(|e| {
        if e.is_timeout() {
            "Connection timed out. Check network or base URL.".to_string()
        } else if e.is_connect() {
            "Could not connect to provider. Verify service is running or check network.".to_string()
        } else {
            format!("Network error: {e}")
        }
    })?;

    let status = response.status();

    if status.is_success() {
        return Ok(true);
    }

    if status == reqwest::StatusCode::UNAUTHORIZED {
        return Err("Invalid API key (401 Unauthorized)".to_string());
    }

    if status == reqwest::StatusCode::PAYMENT_REQUIRED {
        return Err("Account has insufficient credits / balance required".to_string());
    }

    if status == reqwest::StatusCode::FORBIDDEN {
        return Err("Access forbidden (403 Forbidden). Check API key permissions.".to_string());
    }

    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err("Rate limit reached (429 Too Many Requests). Please retry shortly.".to_string());
    }

    if provider_id == "openrouter" && status == reqwest::StatusCode::NOT_FOUND {
        let fallback_url = format!("{}/models", base_url.trim_end_matches('/'));
        let mut fallback_req = client.get(&fallback_url);
        fallback_req = fallback_req.header("HTTP-Referer", "https://getexord.xyz");
        fallback_req = fallback_req.header("X-Title", "Exord");
        fallback_req = fallback_req.header("User-Agent", concat!("Exord/", env!("CARGO_PKG_VERSION")));
        if let Some(key) = api_key {
            let trimmed = key.trim();
            if !trimmed.is_empty() {
                let auth_header = Zeroizing::new(format!("Bearer {trimmed}"));
                fallback_req = fallback_req.header("Authorization", auth_header.as_str());
            }
        }
        let fallback_res = fallback_req
            .send()
            .await
            .map_err(|e| format!("Network error: {e}"))?;
        let fallback_status = fallback_res.status();
        if fallback_status.is_success() {
            return Ok(true);
        }
        if fallback_status == reqwest::StatusCode::UNAUTHORIZED {
            return Err("Invalid API key (401 Unauthorized)".to_string());
        }
        if fallback_status == reqwest::StatusCode::PAYMENT_REQUIRED {
            return Err("Account has insufficient credits / balance required".to_string());
        }
        return Err(format!("Provider returned HTTP status {fallback_status}"));
    }

    Err(format!("Provider returned HTTP status {status}"))
}
