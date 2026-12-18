use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use zeroize::Zeroizing;

pub const SERVICE_NAME: &str = "xyz.getexord.app";
pub const LEGACY_KEY_USER: &str = "api_key";
pub const LEGACY_KEY_PROVIDER_USER: &str = "api_key_provider";
pub const INDEX_USER: &str = "key_index_v1";
pub const LICENSE_USER: &str = "license_tier_v1";

pub fn scoped_provider_id(provider_id: &str, profile_id: Option<&str>) -> String {
    let base = provider_id.trim();
    if base.eq_ignore_ascii_case("custom") {
        if let Some(pid) = profile_id.map(str::trim).filter(|s| !s.is_empty()) {
            return format!("custom:{pid}");
        }
    }
    base.to_string()
}

pub fn base_provider_from_scope(scope: &str) -> &str {
    let trimmed = scope.trim();
    if trimmed.len() >= 7 && trimmed[..7].eq_ignore_ascii_case("custom:") {
        "custom"
    } else {
        trimmed
    }
}

static COUNTER: AtomicU32 = AtomicU32::new(1);

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum KeyStatus {
    Untested,
    Active,
    Invalid,
    RateLimited,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ApiKeyMetadata {
    pub id: String,
    pub provider_id: String,
    pub masked: String,
    pub label: Option<String>,
    pub created_at: u64,
    pub status: KeyStatus,
}

/// Masks a key showing the first 4 and last 4 characters (e.g. `sk-a...3f9a`).
/// Human-readable text for a credential store error. On Linux a missing or locked Secret
/// Service (gnome-keyring, KWallet) is explained; keys are never stored in a file instead.
pub(crate) fn describe_keyring_error(e: &keyring::Error) -> String {
    describe_keyring_error_for(e, cfg!(target_os = "linux"))
}

fn describe_keyring_error_for(e: &keyring::Error, linux: bool) -> String {
    match e {
        keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_) if linux => {
            "The Secret Service is not available. Install and unlock a keyring \
             (gnome-keyring or KWallet) so Exord can store API keys; they are never saved to a file."
                .to_string()
        }
        other => other.to_string(),
    }
}

pub fn mask_key(key: &str) -> String {
    let trimmed = key.trim();
    let char_count = trimmed.chars().count();
    if char_count <= 8 {
        "****".to_string()
    } else {
        let first_four: String = trimmed.chars().take(4).collect();
        let last_four: String = trimmed.chars().skip(char_count - 4).collect();
        format!("{first_four}...{last_four}")
    }
}

/// Windows Credential Manager rejects blobs above 2560 bytes (1280 UTF-16 units for a
/// password), so the key index is split into chunks well below that limit instead of
/// living in one entry. Chunk 0 keeps the legacy `key_index_v1` name, so an index written
/// by an older version is still read as-is.
const INDEX_CHUNK_MAX_UNITS: usize = 1000;
const INDEX_MAX_CHUNKS: usize = 256;
const LABEL_MAX_CHARS: usize = 60;

/// Serializes read-modify-write cycles on the index inside this process.
static INDEX_LOCK: Mutex<()> = Mutex::new(());

fn lock_index() -> std::sync::MutexGuard<'static, ()> {
    INDEX_LOCK.lock().unwrap_or_else(|p| p.into_inner())
}

fn index_chunk_user(chunk: usize) -> String {
    if chunk == 0 {
        INDEX_USER.to_string()
    } else {
        format!("{INDEX_USER}_{chunk}")
    }
}

/// Splits the index into JSON arrays that each fit into one credential entry.
pub(crate) fn pack_index_chunks(index: &[ApiKeyMetadata]) -> Result<Vec<String>, String> {
    let mut chunks: Vec<Vec<&ApiKeyMetadata>> = vec![Vec::new()];
    let mut current_units = 2usize; // "[]"
    for item in index {
        let json = serde_json::to_string(item)
            .map_err(|e| format!("Failed to serialize key index: {e}"))?;
        let units = json.encode_utf16().count() + 1; // + separator
        if units + 2 > INDEX_CHUNK_MAX_UNITS {
            return Err("API key metadata is too long to store".to_string());
        }
        if current_units + units > INDEX_CHUNK_MAX_UNITS {
            chunks.push(Vec::new());
            current_units = 2;
        }
        if let Some(last) = chunks.last_mut() {
            last.push(item);
        }
        current_units += units;
    }
    if chunks.len() > INDEX_MAX_CHUNKS {
        return Err("Too many API keys to index".to_string());
    }
    chunks
        .iter()
        .map(|c| {
            serde_json::to_string(c).map_err(|e| format!("Failed to serialize key index: {e}"))
        })
        .collect()
}

/// Reads the whole index. `Ok(empty)` when none exists yet; `Err` when an existing index
/// cannot be read or parsed, so callers that modify it never overwrite it blindly.
fn try_get_index_for_service(service: &str) -> Result<Vec<ApiKeyMetadata>, String> {
    let mut all: Vec<ApiKeyMetadata> = Vec::new();
    for chunk in 0..INDEX_MAX_CHUNKS {
        let entry = Entry::new(service, &index_chunk_user(chunk))
            .map_err(|e| format!("Failed to initialize keyring index: {}", describe_keyring_error(&e)))?;
        match entry.get_password() {
            Ok(data) => {
                let mut part: Vec<ApiKeyMetadata> = serde_json::from_str(&data)
                    .map_err(|_| "The stored API key index is unreadable".to_string())?;
                all.append(&mut part);
            }
            Err(keyring::Error::NoEntry) => break,
            Err(e) => return Err(format!("Failed to read key index from keyring: {}", describe_keyring_error(&e))),
        }
    }
    Ok(all)
}

pub fn get_index_for_service(service: &str) -> Vec<ApiKeyMetadata> {
    try_get_index_for_service(service).unwrap_or_default()
}

pub fn save_index_for_service(service: &str, index: &[ApiKeyMetadata]) -> Result<(), String> {
    let chunks = pack_index_chunks(index)?;
    for (i, data) in chunks.iter().enumerate() {
        let entry = Entry::new(service, &index_chunk_user(i))
            .map_err(|e| format!("Failed to initialize keyring index: {}", describe_keyring_error(&e)))?;
        entry
            .set_password(data)
            .map_err(|e| format!("Failed to save key index in keyring: {}", describe_keyring_error(&e)))?;
    }
    // Remove stale trailing chunks left over from a longer index.
    for i in chunks.len()..INDEX_MAX_CHUNKS {
        let entry = Entry::new(service, &index_chunk_user(i))
            .map_err(|e| format!("Failed to initialize keyring index: {}", describe_keyring_error(&e)))?;
        match entry.delete_credential() {
            Ok(()) => {}
            Err(keyring::Error::NoEntry) => break,
            Err(e) => return Err(format!("Failed to clean up key index: {e}")),
        }
    }
    Ok(())
}

/// Deletes every index chunk (used by test cleanup).
#[cfg(test)]
fn delete_index_for_service(service: &str) {
    for i in 0..INDEX_MAX_CHUNKS {
        match Entry::new(service, &index_chunk_user(i)).map(|e| e.delete_credential()) {
            Ok(Ok(())) => {}
            _ => break,
        }
    }
}

pub fn get_key_secret_for_service(service: &str, id: &str) -> Result<Zeroizing<String>, String> {
    let entry = Entry::new(service, &format!("key_secret::{id}"))
        .map_err(|e| format!("Failed to initialize keyring entry: {}", describe_keyring_error(&e)))?;
    entry
        .get_password()
        .map(Zeroizing::new)
        .map_err(|e| format!("Failed to retrieve key secret: {e}"))
}

pub fn add_key_for_service(
    service: &str,
    provider_id: &str,
    secret: &str,
    label: Option<String>,
) -> Result<ApiKeyMetadata, String> {
    let trimmed = secret.trim();
    if trimmed.is_empty() {
        return Err("API key cannot be empty".to_string());
    }

    let _guard = lock_index();
    // Fails (instead of starting from an empty list) when the existing index is unreadable.
    let mut index = try_get_index_for_service(service)?;

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let counter_val = COUNTER.fetch_add(1, Ordering::Relaxed);
    let id = format!("k_{}_{:04x}", now, counter_val);
    let masked = mask_key(trimmed);
    let label = label
        .map(|l| l.trim().chars().take(LABEL_MAX_CHARS).collect::<String>())
        .filter(|l| !l.is_empty());

    let meta = ApiKeyMetadata {
        id: id.clone(),
        provider_id: provider_id.to_string(),
        masked,
        label,
        created_at: now,
        status: KeyStatus::Untested,
    };
    index.push(meta.clone());
    // Validate that the index fits before touching the credential store.
    pack_index_chunks(&index)?;

    // Securely store the secret in OS credential store under key_secret::{id}
    let secret_entry = Entry::new(service, &format!("key_secret::{id}"))
        .map_err(|e| format!("Failed to initialize keyring entry: {}", describe_keyring_error(&e)))?;
    secret_entry
        .set_password(trimmed)
        .map_err(|e| format!("Failed to store secret in keyring: {}", describe_keyring_error(&e)))?;

    if let Err(e) = save_index_for_service(service, &index) {
        // Roll back so no orphaned secret stays behind without an index entry.
        let _ = secret_entry.delete_credential();
        return Err(e);
    }

    Ok(meta)
}

pub fn delete_key_by_id_for_service(service: &str, id: &str) -> Result<(), String> {
    let _guard = lock_index();
    let mut index = try_get_index_for_service(service)?;
    if let Ok(entry) = Entry::new(service, &format!("key_secret::{id}")) {
        let _ = entry.delete_credential();
    }
    index.retain(|item| item.id != id);
    save_index_for_service(service, &index)?;
    Ok(())
}

pub fn update_key_status_for_service(service: &str, id: &str, status: KeyStatus) -> Result<(), String> {
    let _guard = lock_index();
    let mut index = try_get_index_for_service(service)?;
    if let Some(item) = index.iter_mut().find(|k| k.id == id) {
        item.status = status;
        save_index_for_service(service, &index)?;
    }
    Ok(())
}

pub fn get_license_tier_for_service(service: &str) -> String {
    if let Ok(entry) = Entry::new(service, LICENSE_USER) {
        if let Ok(tier) = entry.get_password() {
            if tier.eq_ignore_ascii_case("pro") {
                return "pro".to_string();
            }
        }
    }
    "free".to_string()
}

pub fn set_license_tier_for_service(service: &str, tier: &str) -> Result<String, String> {
    let val = if tier.eq_ignore_ascii_case("pro") { "pro" } else { "free" };
    let entry = Entry::new(service, LICENSE_USER)
        .map_err(|e| format!("Failed to initialize keyring entry: {}", describe_keyring_error(&e)))?;
    entry
        .set_password(val)
        .map_err(|e| format!("Failed to store license tier: {e}"))?;
    Ok(val.to_string())
}

pub fn list_keys() -> Result<Vec<ApiKeyMetadata>, String> {
    Ok(get_index_for_service(SERVICE_NAME))
}

pub fn add_key(provider_id: &str, secret: &str, label: Option<String>) -> Result<ApiKeyMetadata, String> {
    add_key_for_service(SERVICE_NAME, provider_id, secret, label)
}

pub fn delete_key_by_id(id: &str) -> Result<(), String> {
    delete_key_by_id_for_service(SERVICE_NAME, id)
}

pub fn get_key_secret(id: &str) -> Result<Zeroizing<String>, String> {
    get_key_secret_for_service(SERVICE_NAME, id)
}

pub fn update_key_status(id: &str, status: KeyStatus) -> Result<(), String> {
    update_key_status_for_service(SERVICE_NAME, id, status)
}

pub fn get_secrets_for_provider_for_service(service: &str, provider_id: &str) -> Vec<Zeroizing<String>> {
    let index = get_index_for_service(service);
    let mut secrets = Vec::new();
    for item in index {
        if item.provider_id.eq_ignore_ascii_case(provider_id) {
            if let Ok(secret) = get_key_secret_for_service(service, &item.id) {
                if !secret.trim().is_empty() {
                    secrets.push(secret);
                }
            }
        }
    }
    secrets
}

pub fn get_secrets_for_provider(provider_id: &str) -> Vec<Zeroizing<String>> {
    get_secrets_for_provider_for_service(SERVICE_NAME, provider_id)
}

pub(crate) fn get_pool_keys_for_provider_for_service(
    service: &str,
    provider_id: &str,
    profile_id: Option<&str>,
    key_id: Option<&str>,
    allow_unscoped_custom_fallback: bool,
) -> Result<Vec<(Option<String>, Zeroizing<String>)>, String> {
    let index = get_index_for_service(service);

    // If an explicit key_id is pinned to the profile, prefer it first while keeping
    // remaining active keys under the same scope as fallback.
    let scope = scoped_provider_id(provider_id, profile_id);
    let mut matching_count = 0usize;
    let mut keys: Vec<(Option<String>, Zeroizing<String>)> = Vec::new();

    let mut scope_items: Vec<&ApiKeyMetadata> = index
        .iter()
        .filter(|item| item.provider_id.eq_ignore_ascii_case(&scope))
        .collect();

    if scope_items.is_empty()
        && provider_id.eq_ignore_ascii_case("custom")
        && profile_id.is_some()
        && allow_unscoped_custom_fallback
    {
        scope_items = index
            .iter()
            .filter(|item| item.provider_id.eq_ignore_ascii_case("custom"))
            .collect();
    }

    if let Some(preferred_id) = key_id.map(str::trim).filter(|s| !s.is_empty()) {
        scope_items.sort_by_key(|item| if item.id == preferred_id { 0 } else { 1 });
    }

    for item in scope_items {
        matching_count += 1;
        if item.status == KeyStatus::Invalid {
            continue;
        }
        if let Ok(secret) = get_key_secret_for_service(service, &item.id) {
            if !secret.trim().is_empty() {
                keys.push((Some(item.id.clone()), secret));
            }
        }
    }

    if !keys.is_empty() {
        return Ok(keys);
    }

    if matching_count > 0 {
        return Err(
            "All configured API keys for this provider are marked invalid (401/403). Please verify or update your keys."
                .to_string(),
        );
    }

    // Legacy slot fallback: never fall back to shared unscoped "custom" when multiple custom profiles exist.
    if !provider_id.eq_ignore_ascii_case("custom")
        || profile_id.is_none()
        || allow_unscoped_custom_fallback
    {
        if let Ok(legacy) = get_legacy_key_for_provider_for_service(service, provider_id) {
            if !legacy.trim().is_empty() {
                return Ok(vec![(None, legacy)]);
            }
        }
    }

    Ok(Vec::new())
}

pub(crate) fn get_pool_keys_for_provider_scoped(
    provider_id: &str,
    profile_id: Option<&str>,
    key_id: Option<&str>,
    allow_unscoped_custom_fallback: bool,
) -> Result<Vec<(Option<String>, Zeroizing<String>)>, String> {
    get_pool_keys_for_provider_for_service(
        SERVICE_NAME,
        provider_id,
        profile_id,
        key_id,
        allow_unscoped_custom_fallback,
    )
}

pub fn get_license_tier() -> String {
    get_license_tier_for_service(SERVICE_NAME)
}

pub fn set_license_tier(tier: &str) -> Result<String, String> {
    set_license_tier_for_service(SERVICE_NAME, tier)
}

fn set_key_for_service(service: &str, key: &str) -> Result<(), String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err("API key cannot be empty".to_string());
    }
    let entry = Entry::new(service, LEGACY_KEY_USER)
        .map_err(|e| format!("Failed to initialize keyring entry: {}", describe_keyring_error(&e)))?;
    entry
        .set_password(trimmed)
        .map_err(|e| format!("Failed to store key in keyring: {}", describe_keyring_error(&e)))?;
    Ok(())
}

fn set_key_for_provider_for_service(
    service: &str,
    provider_id: &str,
    key: &str,
) -> Result<(), String> {
    set_key_for_service(service, key)?;
    let prov_entry = Entry::new(service, LEGACY_KEY_PROVIDER_USER)
        .map_err(|e| format!("Failed to initialize keyring provider entry: {}", describe_keyring_error(&e)))?;
    prov_entry
        .set_password(provider_id.trim())
        .map_err(|e| format!("Failed to store key provider in keyring: {}", describe_keyring_error(&e)))?;
    Ok(())
}

fn has_key_for_service(service: &str) -> Result<bool, String> {
    let entry = Entry::new(service, LEGACY_KEY_USER)
        .map_err(|e| format!("Failed to initialize keyring entry: {}", describe_keyring_error(&e)))?;
    match entry.get_password() {
        Ok(_) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(format!("Keyring error: {e}")),
    }
}

fn delete_key_for_service(service: &str) -> Result<(), String> {
    if let Ok(prov_entry) = Entry::new(service, LEGACY_KEY_PROVIDER_USER) {
        let _ = prov_entry.delete_credential();
    }
    let entry = Entry::new(service, LEGACY_KEY_USER)
        .map_err(|e| format!("Failed to initialize keyring entry: {}", describe_keyring_error(&e)))?;
    match entry.delete_credential() {
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Failed to delete key: {e}")),
    }
}

fn get_legacy_key_for_provider_for_service(
    service: &str,
    provider_id: &str,
) -> Result<Zeroizing<String>, String> {
    // Only return the legacy slot if it is explicitly bound to this provider.
    let bound_provider = Entry::new(service, LEGACY_KEY_PROVIDER_USER)
        .ok()
        .and_then(|e| e.get_password().ok());
    match bound_provider {
        Some(ref bound) if bound.eq_ignore_ascii_case(provider_id) => {}
        _ => {
            return Err(format!(
                "No API key configured for provider '{provider_id}' in credential store"
            ));
        }
    }

    let entry = Entry::new(service, LEGACY_KEY_USER)
        .map_err(|e| format!("Failed to initialize keyring entry: {}", describe_keyring_error(&e)))?;
    entry
        .get_password()
        .map(Zeroizing::new)
        .map_err(|e| match e {
            keyring::Error::NoEntry => "No API key configured in credential store".to_string(),
            other => format!("Failed to retrieve key from keyring: {}", describe_keyring_error(&other)),
        })
}

pub fn set_key(key: &str) -> Result<(), String> {
    set_key_for_service(SERVICE_NAME, key)
}

pub fn set_key_for_provider(provider_id: &str, key: &str) -> Result<(), String> {
    set_key_for_provider_for_service(SERVICE_NAME, provider_id, key)
}

pub fn has_key() -> Result<bool, String> {
    let legacy = has_key_for_service(SERVICE_NAME).unwrap_or(false);
    if legacy {
        return Ok(true);
    }
    let index = get_index_for_service(SERVICE_NAME);
    Ok(!index.is_empty())
}

pub fn delete_key() -> Result<(), String> {
    delete_key_for_service(SERVICE_NAME)
}

// Internal to Rust backend only: NEVER exposed as a Tauri command to the webview.
// Strictly scoped to `provider_id` so keys from one provider never leak to another.
pub(crate) fn get_key_for_provider_for_service(
    service: &str,
    provider_id: &str,
) -> Result<Zeroizing<String>, String> {
    let secrets = get_secrets_for_provider_for_service(service, provider_id);
    if let Some(first) = secrets.into_iter().next() {
        return Ok(first);
    }
    get_legacy_key_for_provider_for_service(service, provider_id)
}

pub(crate) fn get_key_for_provider(provider_id: &str) -> Result<Zeroizing<String>, String> {
    get_key_for_provider_for_service(SERVICE_NAME, provider_id)
}

#[cfg(test)]
mod tests {
    #[test]
    fn linux_errors_explain_the_missing_secret_service_without_a_file_fallback() {
        let missing = keyring::Error::NoStorageAccess("no daemon".into());
        let text = describe_keyring_error_for(&missing, true);
        assert!(text.contains("Secret Service"));
        assert!(text.contains("never saved to a file"));
        assert!(!text.contains("no daemon"));
        // Other platforms and other errors keep the original message.
        assert_eq!(describe_keyring_error_for(&missing, false), missing.to_string());
        let no_entry = keyring::Error::NoEntry;
        assert_eq!(describe_keyring_error_for(&no_entry, true), no_entry.to_string());
    }

    use super::*;

    struct KeyringCleanupGuard<'a> {
        service: &'a str,
    }

    impl<'a> Drop for KeyringCleanupGuard<'a> {
        fn drop(&mut self) {
            let _ = delete_key_for_service(self.service);
            let index = get_index_for_service(self.service);
            for item in index {
                let _ = delete_key_by_id_for_service(self.service, &item.id);
            }
            delete_index_for_service(self.service);
            if let Ok(entry) = Entry::new(self.service, LICENSE_USER) {
                let _ = entry.delete_credential();
            }
            if let Ok(entry) = Entry::new(self.service, LEGACY_KEY_PROVIDER_USER) {
                let _ = entry.delete_credential();
            }
        }
    }

    #[test]
    fn test_mask_key() {
        assert_eq!(mask_key("12345"), "****");
        assert_eq!(mask_key("sk-ant-api03-1234567890abcdef"), "sk-a...cdef");
        assert_eq!(mask_key("sk-123456789"), "sk-1...6789");
    }

    #[test]
    fn test_credential_set_has_and_delete() {
        let service = "xyz.getexord.app.test.single";
        let _guard = KeyringCleanupGuard { service };

        let _ = delete_key_for_service(service);
        assert_eq!(
            has_key_for_service(service).unwrap(),
            false,
            "Fresh state must return false"
        );

        set_key_for_service(service, "test-key-123").expect("Failed to set key");

        assert_eq!(
            has_key_for_service(service).unwrap(),
            true,
            "Must report true after setting key"
        );

        delete_key_for_service(service).expect("Failed to delete key");

        assert_eq!(
            has_key_for_service(service).unwrap(),
            false,
            "Must report false after deletion"
        );
    }

    #[test]
    fn test_multi_key_pool_has_no_per_provider_limit() {
        let service = "xyz.getexord.app.test.multi";
        let _guard = KeyringCleanupGuard { service };

        // Clean up any stale state first
        let index = get_index_for_service(service);
        for item in index {
            let _ = delete_key_by_id_for_service(service, &item.id);
        }
        delete_index_for_service(service);
        if let Ok(entry) = Entry::new(service, LICENSE_USER) {
            let _ = entry.delete_credential();
        }

        // The free tier must not cap the number of keys per provider.
        set_license_tier_for_service(service, "free").unwrap();

        let k1 = add_key_for_service(service, "openai", "sk-proj-key1234567890", None).unwrap();
        assert_eq!(k1.masked, "sk-p...7890");
        assert_eq!(k1.status, KeyStatus::Untested);

        for n in 2..=6 {
            let secret = format!("sk-proj-key{n}234567890");
            add_key_for_service(service, "openai", &secret, None)
                .unwrap_or_else(|e| panic!("key #{n} on free tier must be accepted: {e}"));
        }
        let openai_count = get_index_for_service(service)
            .iter()
            .filter(|k| k.provider_id.eq_ignore_ascii_case("openai"))
            .count();
        assert_eq!(openai_count, 6, "all keys must be stored without a limit");

        // Secret retrieval
        let secret1 = get_key_secret_for_service(service, &k1.id).unwrap();
        assert_eq!(&*secret1, "sk-proj-key1234567890");

        // Delete key
        delete_key_by_id_for_service(service, &k1.id).unwrap();
        let index = get_index_for_service(service);
        assert!(!index.iter().any(|k| k.id == k1.id));
    }

    fn sample_meta(i: usize, label: Option<&str>) -> ApiKeyMetadata {
        ApiKeyMetadata {
            id: format!("k_1765500000_{i:04x}"),
            provider_id: "openrouter".to_string(),
            masked: "sk-o...3f9a".to_string(),
            label: label.map(str::to_string),
            created_at: 1_765_500_000,
            status: KeyStatus::Untested,
        }
    }

    #[test]
    fn test_pack_index_chunks_stay_below_credential_limit() {
        let index: Vec<ApiKeyMetadata> = (0..200)
            .map(|i| sample_meta(i, Some("Work key with a fairly long label")))
            .collect();
        let chunks = pack_index_chunks(&index).unwrap();
        assert!(chunks.len() > 1, "a long index must be split");
        let mut total = 0;
        for chunk in &chunks {
            // Windows stores passwords as UTF-16; the hard limit is 1280 units.
            assert!(chunk.encode_utf16().count() <= INDEX_CHUNK_MAX_UNITS);
            let part: Vec<ApiKeyMetadata> = serde_json::from_str(chunk).unwrap();
            total += part.len();
        }
        assert_eq!(total, 200);
    }

    #[test]
    fn test_pack_index_chunks_empty_and_oversized_entry() {
        assert_eq!(pack_index_chunks(&[]).unwrap(), vec!["[]".to_string()]);
        let huge = sample_meta(1, Some(&"x".repeat(INDEX_CHUNK_MAX_UNITS)));
        assert!(pack_index_chunks(&[huge]).is_err());
    }

    #[test]
    fn test_index_holds_more_than_nine_keys_and_survives_shrink() {
        let service = "xyz.getexord.app.test.many";
        let _guard = KeyringCleanupGuard { service };
        delete_index_for_service(service);

        let mut ids = Vec::new();
        for n in 0..30 {
            let secret = format!("sk-proj-many-key-{n:04}-1234567890");
            let meta = add_key_for_service(service, "openrouter", &secret, Some(format!("key {n}")))
                .unwrap_or_else(|e| panic!("key #{n} must be accepted: {e}"));
            ids.push(meta.id);
        }
        assert_eq!(get_index_for_service(service).len(), 30);

        for id in ids.iter().take(25) {
            delete_key_by_id_for_service(service, id).unwrap();
        }
        let remaining = get_index_for_service(service);
        assert_eq!(remaining.len(), 5);
        assert!(remaining.iter().all(|k| ids[25..].contains(&k.id)));
        // Stale trailing chunks are gone: the index re-reads identically.
        assert_eq!(try_get_index_for_service(service).unwrap().len(), 5);
    }

    #[test]
    fn test_unreadable_index_is_not_overwritten() {
        let service = "xyz.getexord.app.test.corrupt";
        let _guard = KeyringCleanupGuard { service };
        delete_index_for_service(service);

        Entry::new(service, INDEX_USER)
            .unwrap()
            .set_password("{not json")
            .unwrap();
        assert!(add_key_for_service(service, "openai", "sk-proj-key1234567890", None).is_err());
        let raw = Entry::new(service, INDEX_USER).unwrap().get_password().unwrap();
        assert_eq!(raw, "{not json", "a corrupt index must be left untouched");
    }

    #[test]
    fn test_cross_provider_key_isolation() {
        let service = "xyz.getexord.app.test.isolation";
        let _guard = KeyringCleanupGuard { service };

        set_license_tier_for_service(service, "free").unwrap();
        let _k_openai =
            add_key_for_service(service, "openai", "sk-openai-secret-1234567890", None).unwrap();

        // Key for openai must be returned for openai, never for openrouter or custom
        let openai_key = get_key_for_provider_for_service(service, "openai").unwrap();
        assert_eq!(&*openai_key, "sk-openai-secret-1234567890");

        assert!(get_key_for_provider_for_service(service, "openrouter").is_err());
        assert!(get_key_for_provider_for_service(service, "custom").is_err());
        assert!(get_secrets_for_provider_for_service(service, "custom").is_empty());

        // Legacy key bound to groq must not leak to custom or openai
        set_key_for_provider_for_service(service, "groq", "gsk_groq_secret_1234567890").unwrap();
        let groq_key = get_key_for_provider_for_service(service, "groq").unwrap();
        assert_eq!(&*groq_key, "gsk_groq_secret_1234567890");
        assert!(get_key_for_provider_for_service(service, "custom").is_err());
        assert!(get_key_for_provider_for_service(service, "openrouter").is_err());
    }

    #[test]
    fn test_custom_profile_key_isolation() {
        let service = "xyz.getexord.app.test.custom.isolation";
        let _guard = KeyringCleanupGuard { service };

        set_license_tier_for_service(service, "free").unwrap();
        let scope_a = scoped_provider_id("custom", Some("profile_custom_a"));
        let scope_b = scoped_provider_id("custom", Some("profile_custom_b"));
        assert_eq!(scope_a, "custom:profile_custom_a");
        assert_eq!(scope_b, "custom:profile_custom_b");
        assert_eq!(base_provider_from_scope(&scope_a), "custom");

        add_key_for_service(service, &scope_a, "sk-custom-alpha-123456", None).unwrap();
        add_key_for_service(service, &scope_b, "sk-custom-beta-654321", None).unwrap();

        let keys_a = get_pool_keys_for_provider_for_service(
            service,
            "custom",
            Some("profile_custom_a"),
            None,
            false,
        )
        .unwrap();
        let keys_b = get_pool_keys_for_provider_for_service(
            service,
            "custom",
            Some("profile_custom_b"),
            None,
            false,
        )
        .unwrap();
        let keys_c = get_pool_keys_for_provider_for_service(
            service,
            "custom",
            Some("profile_custom_missing"),
            None,
            false,
        )
        .unwrap();

        assert_eq!(keys_a.len(), 1);
        assert_eq!(&*keys_a[0].1, "sk-custom-alpha-123456");
        assert_eq!(keys_b.len(), 1);
        assert_eq!(&*keys_b[0].1, "sk-custom-beta-654321");
        assert!(keys_c.is_empty(), "Missing custom profile must not leak keys from other custom profiles");
    }
}
