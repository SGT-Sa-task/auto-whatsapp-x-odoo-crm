use std::{
    collections::{HashMap, HashSet},
    time::Duration,
};

use serde_json::{json, Value};
use ureq::AgentBuilder;

use crate::{
    error::{AppError, AppResult},
    models::crm::{
        CrmDeal, OdooAreaOption, OdooConnectionConfig, OdooDealFilter, OdooStageItem,
        OdooTestResult, OdooUpdateResult,
    },
};

const ODOO_TIMEOUT_SECS: u64 = 45;

const LEAD_FIELDS: &[&str] = &[
    "name",
    "partner_name",
    "contact_name",
    "email_from",
    "phone",
    "country_id",
    "stage_id",
    "expected_revenue",
    "description",
    "priority",
];

const MIN_LEAD_FIELDS: &[&str] = &["name", "partner_name", "contact_name", "phone", "stage_id"];

pub fn parse_odoo_url(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if !trimmed.starts_with("https://") {
        return Err(AppError::Validation(
            "Odoo URL bắt buộc sử dụng https:// (không gửi API key qua http://)".to_string(),
        ));
    }
    let after_scheme = &trimmed["https://".len()..]; // cắt chuỗi
    if after_scheme.is_empty() {
        return Err(AppError::Validation("Odoo URL không hợp lệ".to_string()));
    }
    let host_part = after_scheme.split('/').next().unwrap_or(""); // lấy host_part
    if host_part.contains('@') {
        return Err(AppError::Validation(
            "Odoo URL không được chứa username:password".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn json2_call(
    config: &OdooConnectionConfig,
    model: &str,
    method: &str,
    payload: Value,
) -> AppResult<Value> {
    let base_url = parse_odoo_url(&config.url)?;
    let api_key = config.api_key.trim();
    if api_key.is_empty() {
        return Err(AppError::Validation(
            "API Key Odoo không được để trống".to_string(),
        ));
    }

    let endpoint = format!("{base_url}/json/2/{model}/{method}");
    let agent = AgentBuilder::new()
        .timeout(Duration::from_secs(ODOO_TIMEOUT_SECS))
        .build();

    let mut req = agent
        .post(&endpoint)
        .set("Content-Type", "application/json; charset=utf-8")
        .set("Authorization", &format!("bearer {api_key}"));

    let db = config.database.trim();
    if !db.is_empty() {
        req = req.set("X-Odoo-Database", db);
    }

    match req.send_json(payload) {
        Ok(resp) => {
            let text = resp.into_string().map_err(|e| AppError::Network(e.to_string()))?;
            if text.trim().is_empty() {
                return Ok(Value::Null);
            }
            serde_json::from_str::<Value>(&text)
                .map_err(|e| AppError::Api {
                    status: 200,
                    message: format!("Odoo trả về dữ liệu không phải JSON: {e}"),
                })
        }
        Err(ureq::Error::Status(status, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            if status == 401 {
                return Err(AppError::Auth(
                    "Odoo HTTP 401: API Key sai hoặc đã hết hạn".to_string(),
                ));
            }
            if status == 403 {
                return Err(AppError::Auth(format!(
                    "Odoo HTTP 403: Không đủ quyền truy cập {model}.{method}"
                )));
            }
            if status == 404 && !body.trim_start().starts_with('{') {
                return Err(AppError::Api {
                    status,
                    message: "Server không hỗ trợ endpoint /json/2 (404 non-JSON)".to_string(),
                });
            }
            Err(AppError::Api {
                status,
                message: if body.is_empty() {
                    format!("Odoo API lỗi HTTP {status}")
                } else {
                    body
                },
            })
        }
        Err(ureq::Error::Transport(err)) => Err(AppError::Network(format!(
            "Lỗi kết nối Odoo: {err}"
        ))),
    }
}

pub fn test_connection_and_metadata(config: &OdooConnectionConfig) -> AppResult<OdooTestResult> {
    let login = config.username.trim();
    if login.is_empty() {
        return Err(AppError::Validation(
            "Username / Login Odoo không được để trống".to_string(),
        ));
    }

    // 1. Tìm user theo login
    let users_val = json2_call(
        config,
        "res.users",
        "search_read",
        json!({
            "domain": [["login", "=", login]],
            "fields": ["name", "login"],
            "limit": 2
        }),
    )?;

    let users = users_val.as_array().ok_or_else(|| {
        AppError::Api {
            status: 200,
            message: "Phản hồi res.users/search_read không đúng định dạng mảng".to_string(),
        }
    })?;

    if users.len() != 1 {
        return Ok(OdooTestResult {
            ok: false,
            message: format!("Không tìm thấy duy nhất tài khoản '{login}' trên Odoo"),
            uid: None,
            user_display_name: None,
            stages: None,
            areas: None,
            campaign_nodes: None,
        });
    }

    let user_id = users[0].get("id").and_then(Value::as_i64).unwrap_or(0);
    let user_name = users[0]
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or(login)
        .to_string();

    // 2. Đối chiếu uid qua context_get (bỏ qua nếu không hỗ trợ)
    if let Ok(ctx_val) = json2_call(config, "res.users", "context_get", json!({})) {
        if let Some(ctx_uid) = ctx_val.get("uid").and_then(Value::as_i64) {
            if ctx_uid != user_id {
                return Ok(OdooTestResult {
                    ok: false,
                    message: format!(
                        "API Key thuộc uid={ctx_uid} không khớp với user '{login}' (uid={user_id})"
                    ),
                    uid: None,
                    user_display_name: None,
                    stages: None,
                    areas: None,
                    campaign_nodes: None,
                });
            }
        }
    }

    // 3. Đọc danh sách cột crm.stage
    let stages_val = json2_call(
        config,
        "crm.stage",
        "search_read",
        json!({
            "domain": [],
            "fields": ["name", "sequence"],
            "order": "sequence asc, id asc"
        }),
    )?;

    let stages: Vec<OdooStageItem> = stages_val
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    Some(OdooStageItem {
                        id: item.get("id")?.as_i64()?,
                        name: item.get("name")?.as_str()?.to_string(),
                        sequence: item.get("sequence").and_then(Value::as_i64).unwrap_or(0),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    // 4. Đọc selection sgt_lead_area nếu có
    let mut areas: Vec<OdooAreaOption> = Vec::new();
    if let Ok(fields_val) = json2_call(
        config,
        "crm.lead",
        "fields_get",
        json!({
            "allfields": ["sgt_lead_area"],
            "attributes": ["type", "selection", "string"]
        }),
    ) {
        if let Some(sel) = fields_val
            .get("sgt_lead_area")
            .and_then(|f| f.get("selection"))
            .and_then(Value::as_array)
        {
            for pair in sel {
                if let Some(arr) = pair.as_array() {
                    if let (Some(k), Some(l)) = (
                        arr.first().and_then(Value::as_str),
                        arr.get(1).and_then(Value::as_str),
                    ) {
                        areas.push(OdooAreaOption {
                            key: k.to_string(),
                            label: l.to_string(),
                        });
                    }
                }
            }
        }
    }

    Ok(OdooTestResult {
        ok: true,
        message: format!("Kết nối Odoo /json/2 thành công ({user_name}, uid={user_id})"),
        uid: Some(user_id),
        user_display_name: Some(user_name),
        stages: Some(stages),
        areas: if areas.is_empty() { None } else { Some(areas) },
        campaign_nodes: None,
    })
}

pub fn fetch_deals(
    config: &OdooConnectionConfig,
    filter: &OdooDealFilter,
) -> AppResult<Vec<CrmDeal>> {
    // 1. Kiểm tra fields khả dụng trên crm.lead
    let fields: Vec<String> = match json2_call(
        config,
        "crm.lead",
        "fields_get",
        json!({ "attributes": ["type"] }),
    ) {
        Ok(val) => {
            if let Some(obj) = val.as_object() {
                let intersected: Vec<String> = LEAD_FIELDS
                    .iter()
                    .filter(|f| obj.contains_key(**f))
                    .map(|f| (*f).to_string())
                    .collect();
                if intersected.is_empty() {
                    MIN_LEAD_FIELDS.iter().map(|s| (*s).to_string()).collect()
                } else {
                    intersected
                }
            } else {
                MIN_LEAD_FIELDS.iter().map(|s| (*s).to_string()).collect()
            }
        }
        Err(_) => MIN_LEAD_FIELDS.iter().map(|s| (*s).to_string()).collect(),
    };

    // 2. Xây dựng domain lọc
    let mut domain: Vec<Value> = Vec::new();
    if let Some(stage_id) = filter.stage_id {
        domain.push(json!(["stage_id", "in", [stage_id]]));
    }
    if !filter.lead_area.trim().is_empty() {
        domain.push(json!(["sgt_lead_area", "=", filter.lead_area.trim()]));
    }
    if let Some(node_id) = filter.campaign_node_id {
        domain.push(json!(["sgt_area_campaign_node_id", "=", node_id]));
    }

    let raw_deals = match json2_call(
        config,
        "crm.lead",
        "search_read",
        json!({
            "domain": domain,
            "fields": fields,
            "order": "id desc",
            "limit": 200,
            "offset": 0
        }),
    ) {
        Ok(v) => v,
        Err(_) => json2_call(
            config,
            "crm.lead",
            "search_read",
            json!({
                "domain": domain,
                "fields": fields,
                "order": "id asc",
                "limit": 200,
                "offset": 0
            }),
        )?,
    };

    let items = raw_deals.as_array().cloned().unwrap_or_default();

    // 3. Lấy mã vùng quốc gia từ res.country
    let mut country_ids: HashSet<i64> = HashSet::new();
    for item in &items {
        if let Some(cid) = extract_many2one_id(item.get("country_id")) {
            country_ids.insert(cid);
        }
    }

    let mut country_codes: HashMap<i64, i64> = HashMap::new();
    if !country_ids.is_empty() {
        let ids_vec: Vec<i64> = country_ids.into_iter().collect();
        if let Ok(countries_val) = json2_call(
            config,
            "res.country",
            "search_read",
            json!({
                "domain": [["id", "in", ids_vec]],
                "fields": ["phone_code"]
            }),
        ) {
            if let Some(arr) = countries_val.as_array() {
                for c in arr {
                    if let (Some(id), Some(code)) = (
                        c.get("id").and_then(Value::as_i64),
                        c.get("phone_code").and_then(Value::as_i64),
                    ) {
                        country_codes.insert(id, code);
                    }
                }
            }
        }
    }

    // 4. Map sang CrmDeal
    let deals = items
        .into_iter()
        .filter_map(|item| {
            let id = item.get("id").and_then(Value::as_i64)?;
            let name = json_str(item.get("name"));
            let partner_name = json_str(item.get("partner_name"));
            let contact_name = json_str(item.get("contact_name"));
            let customer_name = if !contact_name.is_empty() {
                contact_name
            } else if !partner_name.is_empty() {
                partner_name.clone()
            } else {
                name.clone()
            };
            let email = json_str(item.get("email_from"));
            let phone = json_str(item.get("phone"));
            let country_id = extract_many2one_id(item.get("country_id"));
            let country_phone_code = country_id.and_then(|cid| country_codes.get(&cid).copied());
            let normalized_phone = normalize_phone_with_code(&phone, country_phone_code);
            let (stage_id, stage_name) = extract_many2one_pair(item.get("stage_id"));
            let description = json_str(item.get("description"));
            let booth = extract_booth(&description);
            let expected_revenue = item
                .get("expected_revenue")
                .and_then(Value::as_f64)
                .unwrap_or(0.0);

            let has_phone = !normalized_phone.is_empty();
            Some(CrmDeal {
                id,
                name,
                partner_name,
                customer_name,
                email,
                phone,
                country_phone_code,
                normalized_phone,
                stage_id,
                stage_name,
                booth,
                expected_revenue,
                selected: has_phone,
                assigned_instance: String::new(),
                wa_status: if has_phone { "unchecked" } else { "no_phone" }.to_string(),
                send_status: "idle".to_string(),
                last_error: if has_phone {
                    None
                } else {
                    Some("Thiếu số điện thoại trên Odoo Deal".to_string())
                },
                updated_at: None,
            })
        })
        .collect();

    Ok(deals)
}

pub fn update_deal(
    config: &OdooConnectionConfig,
    deal_id: i64,
    note: &str,
    target_stage_id: Option<i64>,
) -> AppResult<OdooUpdateResult> {
    // 1. Chuyển cột & xác minh (Luồng 4.1)
    if let Some(stage_id) = target_stage_id {
        json2_call(
            config,
            "crm.lead",
            "write",
            json!({
                "ids": [deal_id],
                "vals": { "stage_id": stage_id }
            }),
        )?;

        let check_val = json2_call(
            config,
            "crm.lead",
            "search_read",
            json!({
                "domain": [["id", "=", deal_id]],
                "fields": ["stage_id"],
                "limit": 1
            }),
        )?;

        if let Some(first) = check_val.as_array().and_then(|a| a.first()) {
            let (actual_id, _) = extract_many2one_pair(first.get("stage_id"));
            if actual_id != stage_id {
                return Err(AppError::Api {
                    status: 409,
                    message: format!(
                        "Automation rule trên Odoo đã chặn chuyển stage (kỳ vọng {stage_id}, thực tế {actual_id})"
                    ),
                });
            }
        }
    }

    // 2. Ghi log note nội bộ (Luồng 5.2)
    let clean_note = note.trim();
    if !clean_note.is_empty() {
        let html_body = format!("<p>{clean_note}</p>");
        let html_res = json2_call(
            config,
            "crm.lead",
            "message_post",
            json!({
                "ids": [deal_id],
                "message_type": "comment",
                "subtype_xmlid": "mail.mt_note",
                "body": html_body,
                "body_is_html": true
            }),
        );

        if let Err(err) = html_res {
            match err {
                AppError::Auth(_) => return Err(err),
                _ => {
                    // Fallback plain text nếu Odoo từ chối body_is_html
                    json2_call(
                        config,
                        "crm.lead",
                        "message_post",
                        json!({
                            "ids": [deal_id],
                            "message_type": "comment",
                            "subtype_xmlid": "mail.mt_note",
                            "body": clean_note
                        }),
                    )?;
                }
            }
        }
    }

    Ok(OdooUpdateResult {
        ok: true,
        message: "Đã đồng bộ kết quả về Odoo Deal".to_string(),
    })
}

fn json_str(val: Option<&Value>) -> String {
    match val {
        Some(Value::String(s)) => s.trim().to_string(),
        _ => String::new(),
    }
}

fn extract_many2one_id(val: Option<&Value>) -> Option<i64> {
    val?.as_array()?.first()?.as_i64()
}

fn extract_many2one_pair(val: Option<&Value>) -> (i64, String) {
    if let Some(arr) = val.and_then(Value::as_array) {
        let id = arr.first().and_then(Value::as_i64).unwrap_or(0);
        let name = arr
            .get(1)
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        return (id, name);
    }
    (0, String::new())
}

pub fn normalize_phone_with_code(raw: &str, country_phone_code: Option<i64>) -> String {
    let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return String::new();
    }
    if digits.starts_with('0') && digits.len() >= 9 {
        let code = country_phone_code
            .filter(|&c| c > 0)
            .unwrap_or(84);
        return format!("{code}{}", &digits[1..]);
    }
    digits
}

pub fn extract_booth(description: &str) -> String {
    for line in description.lines() {
        let lower = line.to_ascii_lowercase();
        if let Some(pos) = lower.find("booth:") {
            let after = &line[pos + "booth:".len()..];
            let token: String = after
                .trim_start()
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            if !token.is_empty() {
                return token;
            }
        }
    }
    String::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_odoo_url_requires_https_and_no_credentials() {
        assert!(parse_odoo_url("http://crm.example.com").is_err());
        assert!(parse_odoo_url("https://user:pass@crm.example.com").is_err());
        assert_eq!(
            parse_odoo_url("https://crm.example.com/").unwrap(),
            "https://crm.example.com"
        );
    }

    #[test]
    fn normalize_phone_uses_country_code_when_leading_zero() {
        assert_eq!(
            normalize_phone_with_code("090 123 4567", Some(84)),
            "84901234567"
        );
        assert_eq!(
            normalize_phone_with_code("012-345 6789", Some(60)),
            "60123456789"
        );
        assert_eq!(
            normalize_phone_with_code("+60 12-345 6789", Some(60)),
            "60123456789"
        );
    }

    #[test]
    fn extract_booth_parses_booth_from_html_notes() {
        let html = "<p>Lead info</p>\n<p>- Booth: 1102</p>";
        assert_eq!(extract_booth(html), "1102");
        assert_eq!(extract_booth("<p>No booth here</p>"), "");
    }
}
