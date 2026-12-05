use crate::core::config::normalize_server_url;
use crate::error::{AppError, AppResult};
use crate::models::{ConnectionConfig, HealthCheckResult};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

/// Builds a normalized Evolution API endpoint URL from base URL and relative path.
pub fn build_endpoint_url(server_url: &str, path: &str) -> AppResult<String> {
    let base = normalize_server_url(server_url)?;
    let normalized_path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{path}")
    };
    Ok(format!("{base}{normalized_path}"))
}

/// Builds the JSON payload for `POST /send/text`.
pub fn build_send_text_payload(number: &str, text: &str) -> AppResult<Value> {
    let clean_number = number.trim();
    let clean_text = text.trim();
    if clean_number.is_empty() {
        return Err(AppError::Validation(
            "Recipient phone number cannot be empty".to_string(),
        ));
    }
    if clean_text.is_empty() {
        return Err(AppError::Validation(
            "Message text cannot be empty".to_string(),
        ));
    }
    Ok(json!({
        "number": clean_number,
        "text": clean_text
    }))
}

fn new_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(6))
        .timeout_read(Duration::from_secs(20))
        .build()
}

/// Checks reachability of `GET {server_url}/server/ok`.
pub fn check_health(server_url: &str) -> AppResult<HealthCheckResult> {
    let url = build_endpoint_url(server_url, "/server/ok")?;
    let agent = new_agent();
    let started = Instant::now();

    match agent.get(&url).call() {
        Ok(resp) => {
            let status_code = resp.status();
            let latency_ms = started.elapsed().as_millis() as u64;
            let body = resp.into_json::<Value>().ok();
            let version = body
                .as_ref()
                .and_then(|v| v.get("version"))
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let msg = body
                .as_ref()
                .and_then(|v| v.get("message"))
                .and_then(|v| v.as_str())
                .unwrap_or("Evolution Go reachable")
                .to_string();

            Ok(HealthCheckResult {
                reachable: true,
                authenticated: false,
                status_code,
                version,
                latency_ms,
                message: msg,
            })
        }
        Err(ureq::Error::Status(code, resp)) => {
            let latency_ms = started.elapsed().as_millis() as u64;
            let text = resp.into_string().unwrap_or_default();
            Ok(HealthCheckResult {
                reachable: true,
                authenticated: false,
                status_code: code,
                version: None,
                latency_ms,
                message: format!("HTTP {code}: {text}"),
            })
        }
        Err(ureq::Error::Transport(err)) => Err(AppError::Network(format!(
            "Connection failed to {url}: {err}"
        ))),
    }
}

/// Checks both server health and `apikey` authentication against `config`.
pub fn test_connection(config: &ConnectionConfig) -> AppResult<HealthCheckResult> {
    let mut health = check_health(&config.server_url)?;
    if config.api_key.trim().is_empty() {
        health.message = "Server reachable, but API key is empty".to_string();
        return Ok(health);
    }

    match request_evolution_api(config, "GET", "/instance/all", None) {
        Ok(_) => {
            health.authenticated = true;
            if let Some(ref ver) = health.version {
                health.message = format!("Connected to Evolution Go v{ver}");
            } else {
                health.message = "Connected & authenticated".to_string();
            }
            Ok(health)
        }
        Err(err) => {
            health.authenticated = false;
            health.message = err.to_string();
            Ok(health)
        }
    }
}

/// Sends an authenticated HTTP/HTTPS request to Evolution Go with an explicit `apikey`.
pub fn request_evolution_api_with_key(
    server_url: &str,
    api_key: &str,
    method: &str,
    path: &str,
    body: Option<Value>,
) -> AppResult<Value> {
    if api_key.trim().is_empty() {
        return Err(AppError::Auth("API key is not configured".to_string()));
    }

    let url = build_endpoint_url(server_url, path)?;
    let agent = new_agent();

    let req = match method {
        "GET" => agent.get(&url),
        "POST" => agent.post(&url),
        "DELETE" => agent.delete(&url),
        "PUT" => agent.put(&url),
        other => {
            return Err(AppError::Validation(format!(
                "Unsupported HTTP method: {other}"
            )))
        }
    }
    .set("apikey", api_key.trim())
    .set("Content-Type", "application/json");

    let resp = match body {
        Some(payload) => req.send_json(payload),
        None => req.call(),
    };

    match resp {
        Ok(r) => r
            .into_json::<Value>()
            .map_err(|e| AppError::Api {
                status: 200,
                message: format!("Invalid JSON response from Evolution API: {e}"),
            }),
        Err(ureq::Error::Status(code, r)) => {
            let text = r.into_string().unwrap_or_default();
            if code == 401 || code == 403 {
                Err(AppError::Auth(format!(
                    "Authentication failed (HTTP {code}): check GLOBAL_API_KEY"
                )))
            } else {
                Err(AppError::Api {
                    status: code,
                    message: text,
                })
            }
        }
        Err(ureq::Error::Transport(e)) => {
            Err(AppError::Network(format!("Transport error calling {url}: {e}")))
        }
    }
}

/// Sends an authenticated HTTP/HTTPS request to Evolution Go using `config.api_key` (`GLOBAL_API_KEY`).
pub fn request_evolution_api(
    config: &ConnectionConfig,
    method: &str,
    path: &str,
    body: Option<Value>,
) -> AppResult<Value> {
    request_evolution_api_with_key(&config.server_url, &config.api_key, method, path, body)
}

/// Extracts the instances array from Evolution Go's `/instance/all` response (`[...]` or `{ "data": [...] }`).
pub fn extract_instances_array(raw: &Value) -> Vec<Value> {
    if let Some(arr) = raw.as_array() {
        return arr.clone();
    }
    if let Some(arr) = raw.get("data").and_then(|v| v.as_array()) {
        return arr.clone();
    }
    if let Some(arr) = raw.get("instances").and_then(|v| v.as_array()) {
        return arr.clone();
    }
    Vec::new()
}

/// Resolves an instance's `(id, token)` from `GET /instance/all` by its `name` or `id`.
pub fn resolve_instance(config: &ConnectionConfig, instance_name: &str) -> AppResult<(String, String)> {
    let target = instance_name.trim();
    if target.is_empty() {
        return Err(AppError::Validation(
            "Instance name cannot be empty".to_string(),
        ));
    }

    let raw = request_evolution_api(config, "GET", "/instance/all", None)?;
    let items = extract_instances_array(&raw);

    for item in items {
        let name = item
            .get("name")
            .and_then(|v| v.as_str())
            .or_else(|| item.get("instanceName").and_then(|v| v.as_str()))
            .unwrap_or("");
        let id = item
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("");

        if name == target || id == target {
            let resolved_id = if id.is_empty() { target.to_string() } else { id.to_string() };
            let token = item
                .get("token")
                .and_then(|v| v.as_str())
                .filter(|t| !t.trim().is_empty())
                .unwrap_or(config.api_key.trim())
                .to_string();
            return Ok((resolved_id, token));
        }
    }

    Err(AppError::Api {
        status: 404,
        message: format!("Instance '{target}' not found"),
    })
}

/// Sends a WhatsApp text message via `POST /send/text` using the instance's `token`.
pub fn send_text_message(
    config: &ConnectionConfig,
    instance_name: &str,
    number: &str,
    text: &str,
) -> AppResult<Value> {
    let (_id, token) = resolve_instance(config, instance_name)?;
    let payload = build_send_text_payload(number, text)?;
    request_evolution_api_with_key(
        &config.server_url,
        &token,
        "POST",
        "/send/text",
        Some(payload),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_clean_endpoint_urls() {
        assert_eq!(
            build_endpoint_url("https://wa.example.com/", "instance/all").unwrap(),
            "https://wa.example.com/instance/all"
        );
        assert_eq!(
            build_endpoint_url("http://127.0.0.1:8080", "/send/text").unwrap(),
            "http://127.0.0.1:8080/send/text"
        );
        assert!(build_endpoint_url("invalid-url", "/").is_err());
    }

    #[test]
    fn builds_and_validates_send_text_payload() {
        let payload = build_send_text_payload(" 84901234567 ", " Hello! ").unwrap();
        assert_eq!(payload["number"], "84901234567");
        assert_eq!(payload["text"], "Hello!");
        assert!(build_send_text_payload("", "hi").is_err());
        assert!(build_send_text_payload("84901234567", "   ").is_err());
    }

    #[test]
    fn extracts_instances_from_various_shapes() {
        let arr = json!([{"id": "1", "name": "main"}]);
        assert_eq!(extract_instances_array(&arr).len(), 1);

        let wrapped = json!({"data": [{"id": "1", "name": "main"}]});
        assert_eq!(extract_instances_array(&wrapped).len(), 1);
    }

    #[test]
    fn rejects_requests_without_api_key() {
        let cfg = ConnectionConfig {
            server_url: "http://127.0.0.1:8080".into(),
            api_key: "".into(),
            profile_name: "Test".into(),
            environment: "local-docker".into(),
        };
        let err = request_evolution_api(&cfg, "GET", "/instance/all", None).unwrap_err();
        assert!(err.to_string().contains("API key"));
    }
}
