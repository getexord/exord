use serde::{de::DeserializeOwned, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

static TMP_SEQ: AtomicU64 = AtomicU64::new(1);
static PATH_LOCKS: OnceLock<Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>> = OnceLock::new();

fn lock_for_path(path: &Path) -> Arc<Mutex<()>> {
    let key = if let Some(parent) = path.parent() {
        if let Ok(canon_parent) = fs::canonicalize(parent) {
            if let Some(name) = path.file_name() {
                canon_parent.join(name)
            } else {
                path.to_path_buf()
            }
        } else {
            path.to_path_buf()
        }
    } else {
        path.to_path_buf()
    };

    let map_mutex = PATH_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut map = match map_mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    Arc::clone(
        map.entry(key)
            .or_insert_with(|| Arc::new(Mutex::new(()))),
    )
}

#[derive(Default)]
pub struct RecoveryWarnings(pub Mutex<Vec<String>>);

impl RecoveryWarnings {
    pub fn push(&self, item: &str) {
        if let Ok(mut lock) = self.0.lock() {
            if !lock.iter().any(|s| s == item) {
                lock.push(item.to_string());
            }
        }
    }

    pub fn take_all(&self) -> Vec<String> {
        if let Ok(mut lock) = self.0.lock() {
            std::mem::take(&mut *lock)
        } else {
            Vec::new()
        }
    }
}

#[tauri::command]
pub async fn get_config_recovery_warnings(
    state: tauri::State<'_, RecoveryWarnings>,
) -> Result<Vec<String>, String> {
    Ok(state.take_all())
}

pub fn atomic_write_string(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create config directory: {e}"))?;
        }
    }

    let path_lock = lock_for_path(path);
    let _guard = match path_lock.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    atomic_write_string_inner(path, content)
}

fn atomic_write_string_inner(path: &Path, content: &str) -> Result<(), String> {
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config");
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = path.with_file_name(format!("{file_name}.{}.{seq}.tmp", std::process::id()));

    {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file: {e}"))?;
        if let Err(e) = file.write_all(content.as_bytes()) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to write temp file: {e}"));
        }
        let _ = file.sync_all();
    }

    // Brief retry for transient Windows sharing/AV locks on rename after closing tmp handle.
    let retry_delays_ms = [2u64, 5, 15];
    let mut attempt = 0;
    loop {
        match fs::rename(&tmp_path, path) {
            Ok(()) => return Ok(()),
            Err(e) => {
                let transient_win_lock = e.kind() == std::io::ErrorKind::PermissionDenied
                    || matches!(e.raw_os_error(), Some(5) | Some(32));
                if transient_win_lock && attempt < retry_delays_ms.len() {
                    std::thread::sleep(std::time::Duration::from_millis(retry_delays_ms[attempt]));
                    attempt += 1;
                    continue;
                }
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("Failed to finalize atomic write: {e}"));
            }
        }
    }
}

/// Reads and deserializes a JSON file, returning `(value, recovered)`.
/// If the file is missing, returns `(T::default(), false)` without failing.
/// If the file is corrupt/unparseable, moves it to `<name>.bak`, writes fresh defaults
/// atomically, and returns `(T::default(), true)`.
pub fn load_json_or_recover<T>(path: &Path) -> Result<(T, bool), String>
where
    T: DeserializeOwned + Serialize + Default,
{
    let path_lock = lock_for_path(path);
    let _guard = match path_lock.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };

    if !path.exists() {
        return Ok((T::default(), false));
    }

    let data = match fs::read_to_string(path) {
        Ok(d) => d,
        Err(_) => {
            backup_corrupt_file(path);
            let defaults = T::default();
            if let Ok(json) = serde_json::to_string_pretty(&defaults) {
                let _ = atomic_write_string_inner(path, &json);
            }
            return Ok((defaults, true));
        }
    };

    match serde_json::from_str::<T>(&data) {
        Ok(val) => Ok((val, false)),
        Err(_) => {
            backup_corrupt_file(path);
            let defaults = T::default();
            if let Ok(json) = serde_json::to_string_pretty(&defaults) {
                let _ = atomic_write_string_inner(path, &json);
            }
            Ok((defaults, true))
        }
    }
}

fn backup_corrupt_file(path: &Path) {
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config");
    let bak_path = path.with_file_name(format!("{file_name}.bak"));
    let _ = fs::remove_file(&bak_path);
    let _ = fs::rename(path, &bak_path);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_atomic_write_and_corrupt_recovery() {
        let dir = std::env::temp_dir().join(format!("exord_storage_test_{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let file = dir.join("settings.json");

        atomic_write_string(&file, "{ corrupt json").unwrap();
        let (recovered, was_corrupt): (serde_json::Value, bool) =
            load_json_or_recover(&file).unwrap();
        assert!(was_corrupt);
        assert_eq!(recovered, serde_json::Value::Null);
        assert!(dir.join("settings.json.bak").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_concurrent_atomic_write_20_threads() {
        let dir = std::env::temp_dir().join(format!(
            "exord_concurrent_write_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("settings.json");

        let count = 20usize;
        let barrier = Arc::new(std::sync::Barrier::new(count));
        let mut handles = Vec::with_capacity(count);

        for i in 0..count {
            let file_clone = file.clone();
            let barrier_clone = Arc::clone(&barrier);
            handles.push(std::thread::spawn(move || {
                let payload = serde_json::json!({
                    "iteration": i,
                    "theme": if i % 2 == 0 { "dark" } else { "light" },
                    "shortcut": "Ctrl+Shift+Space",
                })
                .to_string();
                barrier_clone.wait();
                atomic_write_string(&file_clone, &payload)
            }));
        }

        for h in handles {
            let res = h.join().expect("Worker thread panicked");
            assert!(res.is_ok(), "Concurrent atomic write failed: {:?}", res);
        }

        let final_content = fs::read_to_string(&file).expect("Failed to read final file");
        let parsed: serde_json::Value =
            serde_json::from_str(&final_content).expect("Final file content must be valid JSON");
        assert!(parsed.get("theme").is_some());

        // Ensure no lingering .tmp files remain after all writes finalize
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(
            leftovers.is_empty(),
            "Unexpected leftover temp files: {:?}",
            leftovers
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
