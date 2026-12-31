use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use crate::{
    core::paths::AppPaths,
    error::{AppError, AppResult},
};

/// Tìm entrypoint của service sidecar Node.js (`dist/<service>.js` hoặc dev `src/services/<service>/index.ts`).
///
/// Thứ tự ưu tiên tìm kiếm:
/// 1. Workspace dev: `node-sidecar/dist/<service>.js` (và `cwd/node-sidecar/dist/<service>.js`)
/// 2. Bundle đã stage trong Tauri `resource_dir` (`resources/node-sidecar/dist/<service>.js` hoặc `node-sidecar/dist/<service>.js`)
/// 3. Bundle đã stage cạnh file thực thi (`resources/node-sidecar/dist/<service>.js` hoặc `node-sidecar/dist/<service>.js`)
/// 4. Fallback TypeScript khi dev: `node-sidecar/src/services/<service>/index.ts` (`use_tsx = true`)
pub fn resolve_node_sidecar_entry(
    app: Option<&AppHandle>,
    paths: &AppPaths,
    service: &str,
) -> AppResult<(PathBuf, bool)> {
    let cwd = std::env::current_dir().ok();
    let resource_dir = app.and_then(|handle| handle.path().resource_dir().ok());
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf));

    resolve_node_sidecar_entry_from_roots(
        paths.workspace_root.as_deref(),
        cwd.as_deref(),
        resource_dir.as_deref(),
        exe_dir.as_deref(),
        service,
    )
}

fn resolve_node_sidecar_entry_from_roots(
    workspace_root: Option<&Path>,
    cwd: Option<&Path>,
    resource_dir: Option<&Path>,
    exe_dir: Option<&Path>,
    service: &str,
) -> AppResult<(PathBuf, bool)> {
    let mut dist_roots = Vec::new();
    let mut dev_roots = Vec::new();

    if let Some(ws) = workspace_root {
        let root = ws.join("node-sidecar");
        dist_roots.push(root.clone());
        dev_roots.push(root);
    }
    if let Some(dir) = cwd {
        let root = dir.join("node-sidecar");
        dist_roots.push(root.clone());
        dev_roots.push(root);
    }
    if let Some(res) = resource_dir {
        dist_roots.push(res.join("resources").join("node-sidecar"));
        dist_roots.push(res.join("node-sidecar"));
    }
    if let Some(exe) = exe_dir {
        dist_roots.push(exe.join("resources").join("node-sidecar"));
        dist_roots.push(exe.join("node-sidecar"));
    }

    let dist_name = format!("{service}.js");
    for root in &dist_roots {
        let dist = root.join("dist").join(&dist_name);
        if dist.is_file() {
            return Ok((dist, false));
        }
    }

    for root in &dev_roots {
        let ts_entry = root
            .join("src")
            .join("services")
            .join(service)
            .join("index.ts");
        if ts_entry.is_file() {
            return Ok((ts_entry, true));
        }
    }

    Err(AppError::Config(format!(
        "Unable to locate node-sidecar entrypoint for service '{service}'"
    )))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn prefers_workspace_dist_over_resource_dir_and_dev_ts() {
        let tmp = TempDir::new().unwrap();
        let ws = tmp.path().join("ws");
        let res = tmp.path().join("res");

        let ws_dist = ws.join("node-sidecar/dist/chrome-playwright.js");
        let ws_ts = ws.join("node-sidecar/src/services/chrome-playwright/index.ts");
        let res_dist = res.join("resources/node-sidecar/dist/chrome-playwright.js");

        fs::create_dir_all(ws_dist.parent().unwrap()).unwrap();
        fs::create_dir_all(ws_ts.parent().unwrap()).unwrap();
        fs::create_dir_all(res_dist.parent().unwrap()).unwrap();
        fs::write(&ws_dist, "// ws").unwrap();
        fs::write(&ws_ts, "// ts").unwrap();
        fs::write(&res_dist, "// res").unwrap();

        let (entry, use_tsx) = resolve_node_sidecar_entry_from_roots(
            Some(&ws),
            None,
            Some(&res),
            None,
            "chrome-playwright",
        )
        .unwrap();
        assert_eq!(entry, ws_dist);
        assert!(!use_tsx);
    }

    #[test]
    fn resolves_staged_resource_dir_for_production() {
        let tmp = TempDir::new().unwrap();
        let res = tmp.path().join("app_resources");
        let res_dist = res.join("resources/node-sidecar/dist/wa-baileys.js");
        fs::create_dir_all(res_dist.parent().unwrap()).unwrap();
        fs::write(&res_dist, "// prod").unwrap();

        let (entry, use_tsx) = resolve_node_sidecar_entry_from_roots(
            None,
            None,
            Some(&res),
            None,
            "wa-baileys",
        )
        .unwrap();
        assert_eq!(entry, res_dist);
        assert!(!use_tsx);
    }

    #[test]
    fn falls_back_to_dev_ts_when_dist_missing() {
        let tmp = TempDir::new().unwrap();
        let ws = tmp.path().join("ws");
        let ws_ts = ws.join("node-sidecar/src/services/wa-baileys/index.ts");
        fs::create_dir_all(ws_ts.parent().unwrap()).unwrap();
        fs::write(&ws_ts, "// ts").unwrap();

        let (entry, use_tsx) =
            resolve_node_sidecar_entry_from_roots(Some(&ws), None, None, None, "wa-baileys")
                .unwrap();
        assert_eq!(entry, ws_ts);
        assert!(use_tsx);
    }

    #[test]
    fn returns_error_when_service_missing() {
        let tmp = TempDir::new().unwrap();
        let err = resolve_node_sidecar_entry_from_roots(
            Some(tmp.path()),
            None,
            None,
            None,
            "unknown-service",
        )
        .unwrap_err();
        assert!(err.to_string().contains("unknown-service"));
    }
}
