use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RegisteredProject {
    pub id: String,
    pub name: String,
    pub path: String,
    pub start_prompt: String,
    pub last_scanned_at: String,
    pub external_api_consent: bool,
}

fn get_projects_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve config directory: {e}"))?;
    if !config_dir.exists() {
        fs::create_dir_all(&config_dir)
            .map_err(|e| format!("Failed to create config directory: {e}"))?;
    }
    Ok(config_dir.join("projects.json"))
}

pub fn list_projects(app: &AppHandle) -> Result<Vec<RegisteredProject>, String> {
    let path = get_projects_file_path(app)?;
    let (projects, recovered) =
        crate::storage::load_json_or_recover::<Vec<RegisteredProject>>(&path)?;
    if recovered {
        if let Some(warn_state) = app.try_state::<crate::storage::RecoveryWarnings>() {
            warn_state.push("projects.json");
        }
    }
    Ok(projects)
}

pub fn save_project(app: &AppHandle, project: RegisteredProject) -> Result<(), String> {
    let mut projects = list_projects(app)?;
    let existing_idx = projects.iter().position(|p| p.id == project.id);

    match existing_idx {
        Some(idx) => projects[idx] = project,
        None => projects.push(project),
    }

    let path = get_projects_file_path(app)?;
    let serialized = serde_json::to_string_pretty(&projects)
        .map_err(|e| format!("Failed to serialize projects: {e}"))?;
    crate::storage::atomic_write_string(&path, &serialized)?;

    Ok(())
}

pub fn delete_project(app: &AppHandle, id: &str) -> Result<(), String> {
    let mut projects = list_projects(app)?;
    projects.retain(|p| p.id != id);

    let path = get_projects_file_path(app)?;
    let serialized = serde_json::to_string_pretty(&projects)
        .map_err(|e| format!("Failed to serialize projects: {e}"))?;
    crate::storage::atomic_write_string(&path, &serialized)?;

    Ok(())
}
