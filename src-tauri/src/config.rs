use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};

const CONFIG_FILE_NAME: &str = "client.json";
pub const ENV_LOCAL_DOCKER: &str = "local-docker";
pub const ENV_VPS: &str = "vps";

/// Persistent connection profile stored in `%LOCALAPPDATA%\AutoWhatsApp\config\client.json`.
#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ConnectionConfig {
    pub server_url: String,
    pub api_key: String,
    pub profile_name: String,
    pub environment: String,
}

impl Default for ConnectionConfig {
    fn default() -> Self {
        Self {
            server_url: "http://127.0.0.1:8080".to_string(),
            api_key: String::new(),
            profile_name: "Local Docker".to_string(),
            environment: ENV_LOCAL_DOCKER.to_string(),
        }
    }
}

impl fmt::Debug for ConnectionConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ConnectionConfig")
            .field("server_url", &self.server_url)
            .field(
                "api_key",
                &if self.api_key.is_empty() {
                    "[EMPTY]"
                } else {
                    "[REDACTED]"
                },
            )
            .field("profile_name", &self.profile_name)
            .field("environment", &self.environment)
            .finish()
    }
}

/// Validates and normalizes an HTTP or HTTPS Evolution API base URL.
pub fn normalize_server_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let rest = if let Some(r) = trimmed.strip_prefix("http://") {
        r
    } else if let Some(r) = trimmed.strip_prefix("https://") {
        r
    } else {
        return Err("Server URL must start with http:// or https://".to_string());
    };

    let host = rest.split('/').next().unwrap_or("");
    if host.is_empty() {
        return Err("Server URL is missing a hostname".to_string());
    }
    if trimmed.contains(char::is_whitespace) {
        return Err("Server URL must not contain whitespace".to_string());
    }

    Ok(trimmed.to_string())
}

/// Normalizes environment tag (`"local-docker"` or `"vps"`).
pub fn normalize_environment(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "vps" => ENV_VPS.to_string(),
        _ => ENV_LOCAL_DOCKER.to_string(),
    }
}

pub fn config_file_path(config_dir: &Path) -> PathBuf {
    config_dir.join(CONFIG_FILE_NAME)
}

/// Loads `client.json` from `config_dir`, or initializes defaults (reading workspace `.env`
/// `SERVER_PORT` and `AUTHENTICATION_API_KEY` read-only in dev mode when available).
pub fn load_connection_config(
    config_dir: &Path,
    workspace_env_path: Option<&Path>,
) -> Result<ConnectionConfig, String> {
    let path = config_file_path(config_dir);
    if path.is_file() {
        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
        let mut parsed: ConnectionConfig = serde_json::from_str(&raw)
            .map_err(|e| format!("Invalid config JSON in {}: {e}", path.display()))?;
        if let Ok(normalized) = normalize_server_url(&parsed.server_url) {
            parsed.server_url = normalized;
        }
        parsed.environment = normalize_environment(&parsed.environment);
        return Ok(parsed);
    }

    let mut cfg = ConnectionConfig::default();
    if let Some(env_path) = workspace_env_path.filter(|p| p.is_file()) {
        let env_map = parse_dotenv(env_path);
        let port = env_map
            .get("SERVER_PORT")
            .and_then(|v| v.trim().parse::<u16>().ok())
            .unwrap_or(8080);
        cfg.server_url = format!("http://127.0.0.1:{port}");
        if let Some(key) = env_map.get("AUTHENTICATION_API_KEY") {
            let trimmed = key.trim();
            if !trimmed.is_empty() && !trimmed.starts_with("CHANGE_ME") {
                cfg.api_key = trimmed.to_string();
            }
        }
    }

    Ok(cfg)
}

/// Validates and atomically persists `client.json` into `config_dir`.
pub fn save_connection_config(
    config_dir: &Path,
    input: &ConnectionConfig,
) -> Result<ConnectionConfig, String> {
    fs::create_dir_all(config_dir)
        .map_err(|e| format!("Failed to create config dir {}: {e}", config_dir.display()))?;

    let normalized = ConnectionConfig {
        server_url: normalize_server_url(&input.server_url)?,
        api_key: input.api_key.trim().to_string(),
        profile_name: if input.profile_name.trim().is_empty() {
            "Default Profile".to_string()
        } else {
            input.profile_name.trim().to_string()
        },
        environment: normalize_environment(&input.environment),
    };

    let path = config_file_path(config_dir);
    let tmp_path = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(&normalized)
        .map_err(|e| format!("Failed to serialize config: {e}"))?;

    fs::write(&tmp_path, json)
        .map_err(|e| format!("Failed to write temp config {}: {e}", tmp_path.display()))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
    }

    if path.exists() {
        let _ = fs::remove_file(&path);
    }
    fs::rename(&tmp_path, &path)
        .map_err(|e| format!("Failed to save config to {}: {e}", path.display()))?;

    Ok(normalized)
}

fn parse_dotenv(path: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(content) = fs::read_to_string(path) else {
        return map;
    };
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let mut val = v.trim().to_string();
        if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
            || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
        {
            val = val[1..val.len() - 1].to_string();
        }
        map.insert(k.trim().to_string(), val);
    }
    map
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn normalizes_and_validates_urls() {
        assert_eq!(
            normalize_server_url("  https://wa.example.com/// ").unwrap(),
            "https://wa.example.com"
        );
        assert_eq!(
            normalize_server_url("http://127.0.0.1:8080/").unwrap(),
            "http://127.0.0.1:8080"
        );
        assert!(normalize_server_url("ftp://example.com").is_err());
        assert!(normalize_server_url("https://").is_err());
        assert!(normalize_server_url("http://bad host.local").is_err());
    }

    #[test]
    fn saves_reloads_and_redacts_api_key() {
        let tmp = TempDir::new().unwrap();
        let cfg_dir = tmp.path().join("config");

        let input = ConnectionConfig {
            server_url: "https://api.saigontrade.vn/".into(),
            api_key: "secret_key_value_1234567890".into(),
            profile_name: "VPS Production".into(),
            environment: "vps".into(),
        };

        let saved = save_connection_config(&cfg_dir, &input).unwrap();
        assert_eq!(saved.server_url, "https://api.saigontrade.vn");
        assert_eq!(saved.environment, "vps");
        assert!(config_file_path(&cfg_dir).is_file());

        let loaded = load_connection_config(&cfg_dir, None).unwrap();
        assert_eq!(loaded, saved);

        let dbg = format!("{loaded:?}");
        assert!(!dbg.contains("secret_key_value_1234567890"));
        assert!(dbg.contains("[REDACTED]"));
    }

    #[test]
    fn dev_fallback_reads_dotenv_when_client_json_missing() {
        let tmp = TempDir::new().unwrap();
        let cfg_dir = tmp.path().join("config");
        let env_path = tmp.path().join(".env");
        fs::write(
            &env_path,
            "SERVER_PORT=18080\nAUTHENTICATION_API_KEY=0123456789abcdef0123456789abcdef\n",
        )
        .unwrap();

        let loaded = load_connection_config(&cfg_dir, Some(&env_path)).unwrap();
        assert_eq!(loaded.server_url, "http://127.0.0.1:18080");
        assert_eq!(loaded.api_key, "0123456789abcdef0123456789abcdef");
    }
}
