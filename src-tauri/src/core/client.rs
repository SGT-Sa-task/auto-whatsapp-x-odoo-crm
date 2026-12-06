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

/// Builds the JSON payload for `POST /message/sendText/{instance}`.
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

/// Checks reachability of `GET {server_url}/`.
pub fn check_health(server_url: &str) -> AppResult<HealthCheckResult> {
    let url = build_endpoint_url(server_url, "/")?;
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
                .unwrap_or("Evolution API reachable")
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

    match request_evolution_api(config, "GET", "/instance/fetchInstances", None) {
        Ok(_) => {
            health.authenticated = true;
            if let Some(ref ver) = health.version {
                health.message = format!("Connected to Evolution API v{ver}");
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

/// Sends an authenticated HTTP/HTTPS request to Evolution API using `ureq` with TLS.
pub fn request_evolution_api(
    config: &ConnectionConfig,
    method: &str,
    path: &str,
    body: Option<Value>,
) -> AppResult<Value> {
    if config.api_key.trim().is_empty() {
        return Err(AppError::Auth("API key is not configured".to_string()));
    }

    let url = build_endpoint_url(&config.server_url, path)?;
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
    .set("apikey", config.api_key.trim())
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
                    "Authentication failed (HTTP {code}): check AUTHENTICATION_API_KEY"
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

/// Sends a WhatsApp text message via `POST /message/sendText/{instance}`.
pub fn send_text_message(
    config: &ConnectionConfig,
    instance_name: &str,
    number: &str,
    text: &str,
) -> AppResult<Value> {
    let instance = instance_name.trim();
    if instance.is_empty() {
        return Err(AppError::Validation(
            "Instance name cannot be empty".to_string(),
        ));
    }
    let payload = build_send_text_payload(number, text)?;
    request_evolution_api(
        config,
        "POST",
        &format!("/message/sendText/{instance}"),
        Some(payload),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_clean_endpoint_urls() {
        assert_eq!(
            build_endpoint_url("https://wa.example.com/", "instance/fetchInstances").unwrap(),
            "https://wa.example.com/instance/fetchInstances"
        );
        assert_eq!(
            build_endpoint_url("http://127.0.0.1:8080", "/message/sendText/main").unwrap(),
            "http://127.0.0.1:8080/message/sendText/main"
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
    fn rejects_requests_without_api_key() {
        let cfg = ConnectionConfig {
            server_url: "http://127.0.0.1:8080".into(),
            api_key: "".into(),
            profile_name: "Test".into(),
            environment: "local-docker".into(),
        };
        let err = request_evolution_api(&cfg, "GET", "/instance/fetchInstances", None).unwrap_err();
        assert!(err.to_string().contains("API key"));
    }
}
