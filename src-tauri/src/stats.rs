use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppStats {
    pub total_sharpened: u64,
    pub total_applied: u64,
    pub total_copied: u64,
    pub rate_limit_errors: u64,
    pub avg_latency_ms: u64,
    pub complexity_counts: HashMap<String, u64>,
}

impl Default for AppStats {
    fn default() -> Self {
        let mut complexity_counts = HashMap::new();
        complexity_counts.insert("trivial".to_string(), 0);
        complexity_counts.insert("small".to_string(), 0);
        complexity_counts.insert("medium".to_string(), 0);
        complexity_counts.insert("large".to_string(), 0);

        Self {
            total_sharpened: 0,
            total_applied: 0,
            total_copied: 0,
            rate_limit_errors: 0,
            avg_latency_ms: 0,
            complexity_counts,
        }
    }
}

impl AppStats {
    pub fn record_sharpen_success(&mut self, latency_ms: u64, complexity: Option<&str>) {
        let old_count = self.total_sharpened;
        let new_count = old_count + 1;
        self.avg_latency_ms = ((self.avg_latency_ms * old_count) + latency_ms) / new_count;
        self.total_sharpened = new_count;

        if let Some(comp) = complexity {
            let key = comp.to_lowercase();
            *self.complexity_counts.entry(key).or_insert(0) += 1;
        }
    }

    pub fn record_rate_limit(&mut self) {
        self.rate_limit_errors += 1;
    }

    pub fn record_applied(&mut self) {
        self.total_applied += 1;
    }

    pub fn record_copied(&mut self) {
        self.total_copied += 1;
    }

    pub fn format_summary(&self) -> String {
        let apply_rate = if self.total_sharpened > 0 {
            (self.total_applied as f64 / self.total_sharpened as f64) * 100.0
        } else {
            0.0
        };

        format!(
            "--- Exord Local Stats Summary ---\n\
             Total Sharpened: {}\n\
             Total Applied: {} ({:.1}%)\n\
             Total Copied: {}\n\
             Rate Limit Errors (429): {}\n\
             Avg Latency: {} ms\n\
             Complexity Distribution:\n\
               - trivial: {}\n\
               - small: {}\n\
               - medium: {}\n\
               - large: {}\n\
             Note: 100% telemetry-free local metrics. Zero prompt or code content stored.",
            self.total_sharpened,
            self.total_applied,
            apply_rate,
            self.total_copied,
            self.rate_limit_errors,
            self.avg_latency_ms,
            self.complexity_counts.get("trivial").unwrap_or(&0),
            self.complexity_counts.get("small").unwrap_or(&0),
            self.complexity_counts.get("medium").unwrap_or(&0),
            self.complexity_counts.get("large").unwrap_or(&0),
        )
    }
}

pub struct StatsState {
    pub data: Mutex<AppStats>,
    pub write_lock: Mutex<()>,
}

impl Default for StatsState {
    fn default() -> Self {
        Self {
            data: Mutex::new(AppStats::default()),
            write_lock: Mutex::new(()),
        }
    }
}

pub fn get_stats_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve config directory: {e}"))?;
    if !config_dir.exists() {
        let _ = fs::create_dir_all(&config_dir);
    }
    Ok(config_dir.join("stats.json"))
}

impl StatsState {
    pub fn load_from_disk(app: &AppHandle) -> Self {
        if let Ok(path) = get_stats_file_path(app) {
            if let Ok((mut stats, recovered)) =
                crate::storage::load_json_or_recover::<AppStats>(&path)
            {
                if recovered {
                    if let Some(warn_state) = app.try_state::<crate::storage::RecoveryWarnings>() {
                        warn_state.push("stats.json");
                    }
                }
                for key in &["trivial", "small", "medium", "large"] {
                    stats.complexity_counts.entry(key.to_string()).or_insert(0);
                }
                return Self {
                    data: Mutex::new(stats),
                    write_lock: Mutex::new(()),
                };
            }
        }
        Self::default()
    }

    pub fn save_to_disk(&self, app: &AppHandle) {
        let Ok(path) = get_stats_file_path(app) else {
            return;
        };
        let Ok(_write_guard) = self.write_lock.lock() else {
            return;
        };
        // Snapshot the latest stats under data lock, then drop data lock before disk I/O.
        let snapshot = {
            let Ok(lock) = self.data.lock() else {
                return;
            };
            lock.clone()
        };
        if let Ok(json) = serde_json::to_string_pretty(&snapshot) {
            let _ = crate::storage::atomic_write_string(&path, &json);
        }
    }

    fn spawn_save(&self, app: &AppHandle) {
        let app_clone = app.clone();
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            handle.spawn_blocking(move || {
                if let Some(state) = app_clone.try_state::<StatsState>() {
                    state.save_to_disk(&app_clone);
                }
            });
        } else {
            self.save_to_disk(app);
        }
    }

    pub fn record_sharpen_success(&self, app: &AppHandle, latency_ms: u64, complexity: Option<&str>) {
        if let Ok(mut lock) = self.data.lock() {
            lock.record_sharpen_success(latency_ms, complexity);
        }
        self.spawn_save(app);
    }

    pub fn record_rate_limit(&self, app: &AppHandle) {
        if let Ok(mut lock) = self.data.lock() {
            lock.record_rate_limit();
        }
        self.spawn_save(app);
    }

    pub fn record_applied(&self, app: &AppHandle) {
        if let Ok(mut lock) = self.data.lock() {
            lock.record_applied();
        }
        self.spawn_save(app);
    }

    pub fn record_copied(&self, app: &AppHandle) {
        if let Ok(mut lock) = self.data.lock() {
            lock.record_copied();
        }
        self.spawn_save(app);
    }
}

#[tauri::command]
pub async fn get_stats(state: State<'_, StatsState>) -> Result<AppStats, String> {
    let lock = state.data.lock().map_err(|e| e.to_string())?;
    Ok(lock.clone())
}

#[tauri::command]
pub async fn record_stat_action(
    app: AppHandle,
    state: State<'_, StatsState>,
    action: String,
) -> Result<(), String> {
    match action.as_str() {
        "applied" => state.record_applied(&app),
        "copied" => state.record_copied(&app),
        "rate_limit" => state.record_rate_limit(&app),
        _ => {}
    }
    Ok(())
}

#[tauri::command]
pub async fn reset_stats(
    app: AppHandle,
    state: State<'_, StatsState>,
) -> Result<AppStats, String> {
    let defaults = AppStats::default();
    if let Ok(mut lock) = state.data.lock() {
        *lock = defaults.clone();
    }
    let app_clone = app.clone();
    let _ = tokio::task::spawn_blocking(move || {
        if let Some(s) = app_clone.try_state::<StatsState>() {
            s.save_to_disk(&app_clone);
        }
    })
    .await;
    Ok(defaults)
}

#[tauri::command]
pub async fn get_stats_summary(state: State<'_, StatsState>) -> Result<String, String> {
    let lock = state.data.lock().map_err(|e| e.to_string())?;
    Ok(lock.format_summary())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_stats_defaults_and_increment() {
        let mut stats = AppStats::default();
        assert_eq!(stats.total_sharpened, 0);
        assert_eq!(stats.total_applied, 0);
        assert_eq!(stats.total_copied, 0);
        assert_eq!(stats.rate_limit_errors, 0);
        assert_eq!(stats.avg_latency_ms, 0);

        stats.record_sharpen_success(1000, Some("small"));
        assert_eq!(stats.total_sharpened, 1);
        assert_eq!(stats.avg_latency_ms, 1000);
        assert_eq!(*stats.complexity_counts.get("small").unwrap(), 1);

        // Rolling average test: (1000 * 1 + 2000) / 2 = 1500
        stats.record_sharpen_success(2000, Some("small"));
        assert_eq!(stats.total_sharpened, 2);
        assert_eq!(stats.avg_latency_ms, 1500);
        assert_eq!(*stats.complexity_counts.get("small").unwrap(), 2);

        stats.record_applied();
        stats.record_copied();
        stats.record_rate_limit();

        assert_eq!(stats.total_applied, 1);
        assert_eq!(stats.total_copied, 1);
        assert_eq!(stats.rate_limit_errors, 1);
    }

    #[test]
    fn test_stats_summary_formatting() {
        let mut stats = AppStats::default();
        stats.record_sharpen_success(1200, Some("medium"));
        stats.record_applied();
        stats.record_copied();

        let summary = stats.format_summary();
        assert!(summary.contains("Total Sharpened: 1"));
        assert!(summary.contains("Total Applied: 1 (100.0%)"));
        assert!(summary.contains("Total Copied: 1"));
        assert!(summary.contains("Avg Latency: 1200 ms"));
        assert!(summary.contains("medium: 1"));
        assert!(summary.contains("telemetry-free"));
        // Assert no prompt or code text leaked
        assert!(!summary.contains("prompt:"));
    }
}
