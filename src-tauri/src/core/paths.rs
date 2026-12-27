use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::{
    error::{AppError, AppResult},
    models::AppPathsSummary,
};

const APP_DIR_NAME: &str = "AutoWhatsApp";

/// Directory layout for the Auto-WhatsApp Thin Client.
#[derive(Debug, Clone)]
pub struct AppPaths {
    pub dev_mode: bool,
    pub workspace_root: Option<PathBuf>,
    pub config_dir: PathBuf,
    pub logs_dir: PathBuf,
    pub temp_dir: PathBuf,
    pub chrome_profiles_dir: PathBuf,
}

impl AppPaths {
    /// Resolves config, logs, and temp directories for the current runtime.
    pub fn resolve() -> AppResult<Self> {
        let local_data = dirs::data_local_dir()
            .or_else(dirs::data_dir)
            .ok_or_else(|| {
                AppError::Config(
                    "Unable to resolve OS local application data directory".to_string(),
                )
            })?;
        let config_base = dirs::config_dir().unwrap_or_else(|| local_data.clone());

        let workspace_root = if cfg!(debug_assertions) {
            find_workspace_root_from_env()
        } else {
            None
        };

        if let Some(ws) = workspace_root {
            return Ok(Self::resolve_for_dev(&ws, &local_data, &config_base));
        }

        Ok(Self::resolve_for_os(&local_data, &config_base))
    }

    /// Resolves OS-standard config, logs, and temp directories.
    pub fn resolve_for_os(local_data_dir: &Path, config_base_dir: &Path) -> Self {
        let app_local = local_data_dir.join(APP_DIR_NAME);
        let config_dir = if cfg!(target_os = "windows") {
            app_local.join("config")
        } else {
            config_base_dir.join(APP_DIR_NAME).join("config")
        };

        Self {
            dev_mode: false,
            workspace_root: None,
            config_dir,
            logs_dir: app_local.join("logs"),
            temp_dir: app_local.join("temp"),
            chrome_profiles_dir: app_local.join("chrome_profiles"),
        }
    }

    /// Resolves dev-mode directories: OS user config dir for `client.json` and workspace `logs/`.
    pub fn resolve_for_dev(
        workspace_root: &Path,
        local_data_dir: &Path,
        config_base_dir: &Path,
    ) -> Self {
        let os_paths = Self::resolve_for_os(local_data_dir, config_base_dir);
        Self {
            dev_mode: true,
            workspace_root: Some(workspace_root.to_path_buf()),
            config_dir: os_paths.config_dir,
            logs_dir: workspace_root.join("logs"),
            temp_dir: os_paths.temp_dir,
            chrome_profiles_dir: os_paths.chrome_profiles_dir,
        }
    }

    /// Creates config, logs, temp, and chrome_profiles directories if missing.
    pub fn ensure_dirs(&self) -> AppResult<()> {
        for dir in [
            &self.config_dir,
            &self.logs_dir,
            &self.temp_dir,
            &self.chrome_profiles_dir,
        ] {
            fs::create_dir_all(dir).map_err(|e| {
                AppError::Io(format!("Failed to create directory {}: {e}", dir.display()))
            })?;
        }
        Ok(())
    }

    pub fn summary(&self) -> AppPathsSummary {
        AppPathsSummary {
            dev_mode: self.dev_mode,
            config_dir: self.config_dir.display().to_string(),
            logs_dir: self.logs_dir.display().to_string(),
            temp_dir: self.temp_dir.display().to_string(),
        }
    }

    pub fn workspace_env_path(&self) -> Option<PathBuf> {
        self.workspace_root
            .as_ref()
            .map(|ws| ws.join(".env"))
            .filter(|p| p.is_file())
    }
}

fn find_workspace_root_from_env() -> Option<PathBuf> {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(found) = find_workspace_root(&manifest_dir) {
        return Some(found);
    }
    std::env::current_dir()
        .ok()
        .and_then(|cwd| find_workspace_root(&cwd))
}

/// Walks up ancestor directories to find the `auto-whatsapp` workspace root.
pub fn find_workspace_root(start: &Path) -> Option<PathBuf> {
    for ancestor in start.ancestors() {
        let has_src_tauri = ancestor.join("src-tauri").join("Cargo.toml").is_file();
        let has_repo_markers = ancestor.join("docker-compose.yml").is_file()
            || ancestor.join(".env.example").is_file();
        if has_src_tauri && has_repo_markers {
            return Some(ancestor.to_path_buf());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn os_paths_resolve_config_logs_and_temp() {
        let tmp = TempDir::new().unwrap();
        let local_data = tmp.path().join("LocalAppData");
        let config_base = tmp.path().join("RoamingAppData");

        let paths = AppPaths::resolve_for_os(&local_data, &config_base);
        assert!(!paths.dev_mode);
        assert_eq!(paths.logs_dir, local_data.join("AutoWhatsApp").join("logs"));
        assert_eq!(paths.temp_dir, local_data.join("AutoWhatsApp").join("temp"));
        if cfg!(target_os = "windows") {
            assert_eq!(
                paths.config_dir,
                local_data.join("AutoWhatsApp").join("config")
            );
        } else {
            assert_eq!(
                paths.config_dir,
                config_base.join("AutoWhatsApp").join("config")
            );
        }

        paths.ensure_dirs().unwrap();
        assert!(paths.config_dir.is_dir());
        assert!(paths.logs_dir.is_dir());
        assert!(paths.temp_dir.is_dir());
    }

    #[test]
    fn dev_paths_use_workspace_logs_and_detect_root() {
        let tmp = TempDir::new().unwrap();
        let ws = tmp.path().join("repo");
        let local_data = tmp.path().join("LocalAppData");
        let config_base = tmp.path().join("ConfigBase");

        fs::create_dir_all(ws.join("src-tauri")).unwrap();
        fs::write(ws.join("src-tauri").join("Cargo.toml"), "[package]").unwrap();
        fs::write(ws.join("docker-compose.yml"), "services: {}").unwrap();

        let detected = find_workspace_root(&ws.join("src-tauri")).unwrap();
        assert_eq!(detected, ws);

        let paths = AppPaths::resolve_for_dev(&ws, &local_data, &config_base);
        assert!(paths.dev_mode);
        assert_eq!(paths.logs_dir, ws.join("logs"));
        assert_eq!(paths.workspace_root.unwrap(), ws);
    }
}
