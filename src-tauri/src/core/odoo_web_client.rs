use std::time::Duration;

use serde_json::{json, Value};

use crate::{
    core::odoo_auth::parse_odoo_url,
    error::{AppError, AppResult},
};

fn new_odoo_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout(Duration::from_secs(45))
        .build()
}

/// Parses a JSON-RPC response returned by `/web/dataset/call_kw`.
/// Maps `odoo.http.SessionExpiredException` (or code 100) to `AppError::Auth` without leaking secrets.
pub fn parse_call_kw_response(body: &Value, model: &str, method: &str) -> AppResult<Value> {
    if let Some(err_obj) = body.get("error") {
        let code = err_obj.get("code").and_then(Value::as_i64).unwrap_or(0);
        let err_name = err_obj
            .pointer("/data/name")
            .and_then(Value::as_str)
            .unwrap_or("");
        let top_msg = err_obj
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("Odoo RPC error");
        let detail_msg = err_obj
            .pointer("/data/message")
            .and_then(Value::as_str)
            .unwrap_or(top_msg);

        if code == 100
            || err_name == "odoo.http.SessionExpiredException"
            || top_msg.to_ascii_lowercase().contains("session expired")
        {
            return Err(AppError::Auth(
                "Phiên đăng nhập Odoo đã hết hạn. Vui lòng đăng nhập lại.".to_string(),
            ));
        }

        if err_name == "odoo.exceptions.AccessError" {
            return Err(AppError::Auth(format!(
                "Tài khoản không có quyền truy cập {model}.{method}: {detail_msg}"
            )));
        }

        return Err(AppError::Api {
            status: 200,
            message: format!("Odoo RPC ({model}.{method}): {detail_msg}"),
        });
    }

    Ok(body.get("result").cloned().unwrap_or(Value::Null))
}

/// Calls Odoo Web Controller ORM endpoint `POST {base_url}/web/dataset/call_kw/{model}/{method}`
/// authenticated with `Cookie: session_id=...`.
pub fn call_kw(
    base_url: &str,
    session_id: &str,
    model: &str,
    method: &str,
    args: Value,
    kwargs: Value,
) -> AppResult<Value> {
    let normalized_base = parse_odoo_url(base_url)?;
    let clean_session = session_id.trim();
    if clean_session.is_empty() {
        return Err(AppError::Auth(
            "Thiếu phiên đăng nhập Odoo. Vui lòng đăng nhập lại.".to_string(),
        ));
    }

    let endpoint = format!("{normalized_base}/web/dataset/call_kw/{model}/{method}");
    let payload = json!({
        "jsonrpc": "2.0",
        "method": "call",
        "params": {
            "model": model,
            "method": method,
            "args": args,
            "kwargs": kwargs,
        },
        "id": 1,
    });

    let response = new_odoo_agent()
        .post(&endpoint)
        .set("Content-Type", "application/json; charset=utf-8")
        .set("Cookie", &format!("session_id={clean_session}"))
        .send_json(payload);

    match response {
        Ok(resp) => {
            let text = resp.into_string().map_err(|e| {
                AppError::Network(format!("Không thể đọc dữ liệu trả về từ Odoo: {e}"))
            })?;
            let parsed: Value = serde_json::from_str(&text).map_err(|e| AppError::Api {
                status: 200,
                message: format!("Phản hồi Odoo ({model}.{method}) không phải JSON hợp lệ: {e}"),
            })?;
            parse_call_kw_response(&parsed, model, method)
        }
        Err(ureq::Error::Status(status, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            if status == 401 {
                return Err(AppError::Auth(
                    "Phiên đăng nhập Odoo không hợp lệ hoặc đã hết hạn (HTTP 401).".to_string(),
                ));
            }
            if status == 403 {
                return Err(AppError::Auth(format!(
                    "Từ chối quyền truy cập Odoo {model}.{method} (HTTP 403)."
                )));
            }
            if let Ok(parsed) = serde_json::from_str::<Value>(&text) {
                return parse_call_kw_response(&parsed, model, method);
            }
            Err(AppError::Api {
                status,
                message: format!("Odoo HTTP {status} tại {model}.{method}"),
            })
        }
        Err(ureq::Error::Transport(err)) => Err(AppError::Network(format!(
            "Lỗi kết nối mạng tới Odoo ({model}.{method}): {err}"
        ))),
    }
}
