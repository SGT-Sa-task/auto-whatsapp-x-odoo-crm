use std::{collections::HashSet, time::Duration};

use serde_json::{json, Value};

use crate::{
    core::odoo_client::parse_odoo_url,
    error::{AppError, AppResult},
    models::{
        auth::{OdooAuthConfig, OdooSession},
        wa_crm::{
            WaCrmAreaOption, WaCrmCampaignNode, WaCrmDealFilter, WaCrmLead, WaCrmMetadata,
            WaCrmStageItem,
        },
    },
};

const LEAD_FIELDS: &[&str] = &[
    "id",
    "name",
    "partner_name",
    "contact_name",
    "email_from",
    "phone",
    "website",
    "stage_id",
    "x_url_fb_profile",
    "sgt_area_campaign_node_id",
    "priority",
    "description",
];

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

/// Builds the AND-combined Odoo domain for `crm.lead` `search_read`.
pub fn build_lead_domain(filter: &WaCrmDealFilter, session_uid: i64) -> Vec<Value> {
    let mut domain: Vec<Value> = Vec::new();

    if !filter.stage_ids.is_empty() {
        domain.push(json!(["stage_id", "in", filter.stage_ids]));
    }
    if filter.only_my_deals && session_uid > 0 {
        domain.push(json!(["user_id", "=", session_uid]));
    }
    let trimmed_area = filter.lead_area.trim();
    if !trimmed_area.is_empty() {
        domain.push(json!(["sgt_lead_area", "=", trimmed_area]));
    }
    if let Some(node_id) = filter.campaign_node_id {
        if node_id > 0 {
            domain.push(json!(["sgt_area_campaign_node_id", "=", node_id]));
        }
    }

    domain
}

fn json_str_field(record: &Value, key: &str) -> String {
    record
        .get(key)
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

fn extract_many2one(record: &Value, key: &str) -> Option<(i64, String)> {
    let arr = record.get(key)?.as_array()?;
    let id = arr.first()?.as_i64()?;
    let label = arr
        .get(1)
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    Some((id, label))
}

/// Loads filter metadata (`crm.stage`, `sgt_lead_area`, `sgt_area_campaign_node_id`) using Odoo Web Session.
pub fn load_metadata(cfg: &OdooAuthConfig, session: &OdooSession) -> AppResult<WaCrmMetadata> {
    let stages_val = call_kw(
        &cfg.url,
        &session.session_id,
        "crm.stage",
        "search_read",
        json!([[]]),
        json!({
            "fields": ["id", "name", "sequence"],
            "order": "sequence asc, id asc",
        }),
    )?;

    let mut stages: Vec<WaCrmStageItem> = Vec::new();
    if let Some(arr) = stages_val.as_array() {
        for item in arr {
            if let Some(id) = item.get("id").and_then(Value::as_i64) {
                let name = json_str_field(item, "name");
                let sequence = item.get("sequence").and_then(Value::as_i64).unwrap_or(0);
                stages.push(WaCrmStageItem { id, name, sequence });
            }
        }
    }

    let mut areas: Vec<WaCrmAreaOption> = Vec::new();
    let mut campaign_nodes: Vec<WaCrmCampaignNode> = Vec::new();

    if let Ok(fields_meta) = call_kw(
        &cfg.url,
        &session.session_id,
        "crm.lead",
        "fields_get",
        json!([]),
        json!({
            "allfields": ["sgt_lead_area", "sgt_area_campaign_node_id"],
            "attributes": ["type", "selection", "relation", "string"],
        }),
    ) {
        if let Some(selection) = fields_meta
            .pointer("/sgt_lead_area/selection")
            .and_then(Value::as_array)
        {
            for pair in selection {
                if let Some(pair_arr) = pair.as_array() {
                    let key = pair_arr
                        .first()
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .trim();
                    let label = pair_arr
                        .get(1)
                        .and_then(Value::as_str)
                        .unwrap_or(key)
                        .trim();
                    if !key.is_empty() {
                        areas.push(WaCrmAreaOption {
                            key: key.to_string(),
                            label: label.to_string(),
                        });
                    }
                }
            }
        }

        let node_relation = fields_meta
            .pointer("/sgt_area_campaign_node_id/relation")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();

        if !node_relation.is_empty() {
            if let Ok(rel_rows) = call_kw(
                &cfg.url,
                &session.session_id,
                node_relation,
                "search_read",
                json!([[]]),
                json!({
                    "fields": ["id", "display_name"],
                    "order": "id desc",
                    "limit": 300,
                }),
            ) {
                if let Some(arr) = rel_rows.as_array() {
                    for row in arr {
                        if let Some(id) = row.get("id").and_then(Value::as_i64) {
                            let name = json_str_field(row, "display_name");
                            if !name.is_empty() {
                                campaign_nodes.push(WaCrmCampaignNode { id, name });
                            }
                        }
                    }
                }
            }
        }

        // Fallback: collect distinct campaign nodes directly from crm.lead if lookup model ACL is restricted
        if campaign_nodes.is_empty() {
            if let Ok(lead_rows) = call_kw(
                &cfg.url,
                &session.session_id,
                "crm.lead",
                "search_read",
                json!([[["sgt_area_campaign_node_id", "!=", false]]]),
                json!({
                    "fields": ["sgt_area_campaign_node_id"],
                    "order": "id desc",
                    "limit": 400,
                }),
            ) {
                if let Some(arr) = lead_rows.as_array() {
                    let mut seen = HashSet::new();
                    for row in arr {
                        let Some((id, name)) = extract_many2one(row, "sgt_area_campaign_node_id")
                        else {
                            continue;
                        };
                        if !name.is_empty() && seen.insert(id) {
                            campaign_nodes.push(WaCrmCampaignNode { id, name });
                        }
                    }
                }
            }
        }
    }

    Ok(WaCrmMetadata {
        uid: session.uid,
        stages,
        areas,
        campaign_nodes,
    })
}

/// Fetches read-only `crm.lead` records directly with `LEAD_FIELDS` and `"priority desc, id desc"`.
pub fn fetch_deals(
    cfg: &OdooAuthConfig,
    session: &OdooSession,
    filter: &WaCrmDealFilter,
) -> AppResult<Vec<WaCrmLead>> {
    let domain = build_lead_domain(filter, session.uid);
    let clamped_limit = if filter.limit == 0 {
        200
    } else {
        filter.limit.min(500)
    };

    let raw_deals = call_kw(
        &cfg.url,
        &session.session_id,
        "crm.lead",
        "search_read",
        json!([domain]),
        json!({
            "fields": LEAD_FIELDS,
            "limit": clamped_limit,
            "offset": filter.offset,
            "order": "priority desc, id desc",
        }),
    )?;

    serde_json::from_value::<Vec<WaCrmLead>>(raw_deals).map_err(|e| AppError::Api {
        status: 200,
        message: format!("Không thể parse dữ liệu crm.lead trả về: {e}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_lead_domain_combines_and_conditions() {
        let filter = WaCrmDealFilter {
            stage_ids: vec![1, 2],
            only_my_deals: true,
            lead_area: "new".to_string(),
            campaign_node_id: Some(129),
            limit: 200,
            offset: 0,
        };
        let domain = build_lead_domain(&filter, 42);
        assert_eq!(
            json!([domain]),
            json!([
                ["stage_id", "in", [1, 2]],
                ["user_id", "=", 42],
                ["sgt_lead_area", "=", "new"],
                ["sgt_area_campaign_node_id", "=", 129]
            ])
        );
    }

    #[test]
    fn test_build_lead_domain_skips_empty_filters() {
        let filter = WaCrmDealFilter {
            stage_ids: vec![],
            only_my_deals: false,
            lead_area: "   ".to_string(),
            campaign_node_id: None,
            limit: 50,
            offset: 0,
        };
        let domain = build_lead_domain(&filter, 42);
        assert_eq!(json!([domain]), json!([]));
    }

    #[test]
    fn test_parse_call_kw_response_detects_session_expired() {
        let expired = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "error": {
                "code": 100,
                "message": "Odoo Session Expired",
                "data": {
                    "name": "odoo.http.SessionExpiredException",
                    "message": "Session expired"
                }
            }
        });
        let err = parse_call_kw_response(&expired, "crm.lead", "search_read").unwrap_err();
        assert!(matches!(err, AppError::Auth(_)));
    }

    #[test]
    fn test_deserialize_wa_crm_lead_and_serialize_camel_case() {
        let sample = json!({
            "id": 23689,
            "name": "SineTest Technologies Pte Ltd",
            "partner_name": "SineTest Technologies Pte Ltd",
            "contact_name": "David Choong",
            "email_from": false,
            "phone": "+6588287802",
            "website": "https://sinetest.com/",
            "stage_id": [2, "2.Đã tương tác"],
            "x_url_fb_profile": "https://southeastasia2026.smallworldlabs.com/co/sinetest-technologies-pte-ltd",
            "sgt_area_campaign_node_id": [129, "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026"],
            "priority": "0"
        });

        let lead: WaCrmLead = serde_json::from_value(sample).unwrap();
        assert_eq!(lead.id, 23689);
        assert_eq!(lead.partner_name, "SineTest Technologies Pte Ltd");
        assert_eq!(lead.contact_name, "David Choong");
        assert_eq!(lead.email_from, "");
        assert_eq!(lead.phone, "+6588287802");
        assert_eq!(lead.stage_id, Some((2, "2.Đã tương tác".to_string())));
        assert_eq!(
            lead.sgt_area_campaign_node_id,
            Some((
                129,
                "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026".to_string()
            ))
        );

        let ipc_json = serde_json::to_value(&lead).unwrap();
        assert_eq!(ipc_json["partnerName"], "SineTest Technologies Pte Ltd");
        assert_eq!(ipc_json["stageId"], json!([2, "2.Đã tương tác"]));
        assert_eq!(
            ipc_json["xUrlFbProfile"],
            "https://southeastasia2026.smallworldlabs.com/co/sinetest-technologies-pte-ltd"
        );
        assert_eq!(
            ipc_json["sgtAreaCampaignNodeId"],
            json!([129, "CD0294 - 26W49 - SEMICON SOUTHEAST ASIA 2026"])
        );
    }
}
