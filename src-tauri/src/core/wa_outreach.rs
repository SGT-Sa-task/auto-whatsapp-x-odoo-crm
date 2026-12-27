use chrono::Local;
use serde_json::{json, Value};

use crate::{
    core::{
        client::{request_evolution_api, send_text_message},
        odoo_web_client, wa_checker,
    },
    error::{AppError, AppResult},
    models::{
        auth::{OdooAuthConfig, OdooSession},
        wa_crm::{
            WaGuardDealResult, WaSendOutreachRequest, WaSendOutreachResult, WaSyncOdooRequest,
            WaSyncOdooResult,
        },
        ConnectionConfig,
    },
};

pub fn build_guard_domain(
    deal_id: i64,
    allowed_stage_ids: &[i64],
    only_my_deals: bool,
    uid: i64,
) -> Vec<Value> {
    let mut domain = vec![json!(["id", "=", deal_id])];
    if !allowed_stage_ids.is_empty() {
        domain.push(json!(["stage_id", "in", allowed_stage_ids]));
    }
    if only_my_deals {
        domain.push(json!(["user_id", "=", uid]));
    }
    domain
}

pub fn guard_deal_via_session(
    cfg: &OdooAuthConfig,
    session: &OdooSession,
    deal_id: i64,
    allowed_stage_ids: &[i64],
    only_my_deals: bool,
) -> AppResult<WaGuardDealResult> {
    if deal_id <= 0 {
        return Err(AppError::Validation("Deal ID không hợp lệ".to_string()));
    }

    let domain = build_guard_domain(deal_id, allowed_stage_ids, only_my_deals, session.uid);
    let result = odoo_web_client::call_kw(
        &cfg.url,
        &session.session_id,
        "crm.lead",
        "search_count",
        json!([domain]),
        json!({}),
    )?;

    let count = result.as_i64().unwrap_or(0);
    if count > 0 {
        Ok(WaGuardDealResult {
            deal_id,
            allowed: true,
            reason: None,
        })
    } else {
        Ok(WaGuardDealResult {
            deal_id,
            allowed: false,
            reason: Some(
                "Deal không còn ở stage cho phép hoặc không thuộc phụ trách của bạn".to_string(),
            ),
        })
    }
}

// Ví dụ: "  data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA  " -> "iVBORw0KGgoAAAANSUhEUgAAAAUA"
// "SGVsbG8gV29ybGQh" -> "SGVsbG8gV29ybGQh"
fn strip_data_url_prefix(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(idx) = trimmed.find(";base64,") {
        &trimmed[idx + ";base64,".len()..]
    } else {
        trimmed
    }
}

pub fn build_send_media_payload(
    normalized_number: &str,
    req: &WaSendOutreachRequest,
) -> AppResult<Value> {
    let Some(media) = req.media.as_ref() else {
        return Err(AppError::Validation(
            "Thiếu thông tin file đính kèm".to_string(),
        ));
    };

    let clean_base64 = strip_data_url_prefix(&media.base64);
    if clean_base64.is_empty() {
        return Err(AppError::Validation(
            "Nội dung file đính kèm (base64) bị rỗng".to_string(),
        ));
    }

    let clean_file_name = media.file_name.trim();
    if clean_file_name.is_empty() {
        return Err(AppError::Validation(
            "Tên file đính kèm không được rỗng".to_string(),
        ));
    }

    let clean_mime = if media.mime_type.trim().is_empty() {
        "application/octet-stream"
    } else {
        media.mime_type.trim()
    };

    let clean_media_type = match media.media_type.trim().to_ascii_lowercase().as_str() {
        "image" | "video" | "document" | "audio" => media.media_type.trim().to_ascii_lowercase(),
        _ if clean_mime.starts_with("image/") => "image".to_string(),
        _ if clean_mime.starts_with("video/") => "video".to_string(),
        _ if clean_mime.starts_with("audio/") => "audio".to_string(),
        _ => "document".to_string(),
    };

    Ok(json!({
        "number": normalized_number,
        "mediatype": clean_media_type,
        "mimetype": clean_mime,
        "caption": req.text.trim(),
        "media": clean_base64,
        "fileName": clean_file_name
    }))
}

pub fn send_outreach_message(
    evo_cfg: &ConnectionConfig,
    req: &WaSendOutreachRequest,
) -> AppResult<WaSendOutreachResult> {
    let instance = req.instance_name.trim();
    if instance.is_empty() {
        return Err(AppError::Validation(
            "Thiếu WhatsApp Instance để gửi tin nhắn".to_string(),
        ));
    }

    let normalized_number = wa_checker::normalize_wa_phone(&req.number);
    if normalized_number.is_empty() {
        return Err(AppError::Validation(
            "Số điện thoại người nhận không hợp lệ".to_string(),
        ));
    }

    let (resp, sent_with_media) = if req.media.is_some() {
        let payload = build_send_media_payload(&normalized_number, req)?;
        let resp = request_evolution_api(
            evo_cfg,
            "POST",
            &format!("/message/sendMedia/{instance}"),
            Some(payload),
        )?;
        (resp, true)
    } else {
        let resp = send_text_message(evo_cfg, instance, &normalized_number, &req.text)?;
        (resp, false)
    };

    let message_id = resp
        .pointer("/key/id")
        .and_then(Value::as_str)
        .or_else(|| resp.get("id").and_then(Value::as_str))
        .map(str::to_string);

    Ok(WaSendOutreachResult {
        number: normalized_number,
        instance_name: instance.to_string(),
        message_id,
        sent_with_media,
    })
}

pub fn format_sgt_note(message: &str, timestamp: &str) -> String {
    let clean_msg = message.trim();
    format!("[SGT-APP] - {timestamp} - {clean_msg}")
}

pub fn build_message_post_payload(deal_id: i64, formatted_note: &str) -> (Value, Value) {
    let args = json!([[deal_id]]);
    let kwargs = json!({
        "body": formatted_note,
        "message_type": "comment",
        "subtype_xmlid": "mail.mt_note"
    });
    (args, kwargs)
}

pub fn sync_deal_odoo_via_session(
    cfg: &OdooAuthConfig,
    session: &OdooSession,
    req: &WaSyncOdooRequest,
) -> AppResult<WaSyncOdooResult> {
    if req.deal_id <= 0 {
        return Err(AppError::Validation("Deal ID không hợp lệ".to_string()));
    }
    if req.note_message.trim().is_empty() {
        return Err(AppError::Validation(
            "Nội dung Log Note không được rỗng".to_string(),
        ));
    }

    let now_str = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let formatted_note = format_sgt_note(&req.note_message, &now_str);
    let (post_args, post_kwargs) = build_message_post_payload(req.deal_id, &formatted_note);

    let post_res = odoo_web_client::call_kw(
        &cfg.url,
        &session.session_id,
        "crm.lead",
        "message_post",
        post_args,
        post_kwargs,
    )?;

    let mail_message_id = post_res
        .as_array()
        .and_then(|arr| arr.first())
        .and_then(Value::as_i64)
        .or_else(|| post_res.as_i64());

    let mut stage_updated = false;
    if let Some(stage_id) = req.target_stage_id {
        if stage_id <= 0 {
            return Err(AppError::Validation("Stage ID đích không hợp lệ".to_string()));
        }
        let write_res = odoo_web_client::call_kw(
            &cfg.url,
            &session.session_id,
            "crm.lead",
            "write",
            json!([[req.deal_id], { "stage_id": stage_id }]),
            json!({}),
        )?;
        stage_updated = write_res.as_bool().unwrap_or(true);
    }

    Ok(WaSyncOdooResult {
        deal_id: req.deal_id,
        mail_message_id,
        stage_updated,
        target_stage_id: req.target_stage_id,
        formatted_note,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::wa_crm::WaOutreachMedia;

    #[test]
    fn builds_guard_domain_with_stage_and_owner_filters() {
        let d1 = build_guard_domain(42, &[1, 2], true, 9);
        assert_eq!(d1.len(), 3);
        assert_eq!(d1[0], json!(["id", "=", 42]));
        assert_eq!(d1[1], json!(["stage_id", "in", [1, 2]]));
        assert_eq!(d1[2], json!(["user_id", "=", 9]));

        let d2 = build_guard_domain(42, &[], false, 9);
        assert_eq!(d2.len(), 1);
    }

    #[test]
    fn builds_send_media_payload_and_strips_data_url() {
        let req = WaSendOutreachRequest {
            instance_name: "inst-01".to_string(),
            number: "84901234567".to_string(),
            text: "  Hello booth 2470  ".to_string(),
            media: Some(WaOutreachMedia {
                base64: "data:image/png;base64,iVBORw0KGgo=".to_string(),
                file_name: "brochure.png".to_string(),
                mime_type: "image/png".to_string(),
                media_type: "image".to_string(),
            }),
        };
        let payload = build_send_media_payload("84901234567", &req).unwrap();
        assert_eq!(payload["number"], "84901234567");
        assert_eq!(payload["mediatype"], "image");
        assert_eq!(payload["mimetype"], "image/png");
        assert_eq!(payload["caption"], "Hello booth 2470");
        assert_eq!(payload["media"], "iVBORw0KGgo=");
        assert_eq!(payload["fileName"], "brochure.png");
    }

    #[test]
    fn rejects_empty_media_base64() {
        let req = WaSendOutreachRequest {
            instance_name: "inst-01".to_string(),
            number: "84901234567".to_string(),
            text: "Hello".to_string(),
            media: Some(WaOutreachMedia {
                base64: "   ".to_string(),
                file_name: "brochure.png".to_string(),
                mime_type: "image/png".to_string(),
                media_type: "image".to_string(),
            }),
        };
        assert!(build_send_media_payload("84901234567", &req).is_err());
    }

    #[test]
    fn formats_sgt_note_and_builds_message_post_payload() {
        let note = format_sgt_note("Đã gửi tin nhắn", "2026-12-11 17:10:00");
        assert_eq!(note, "[SGT-APP] - 2026-12-11 17:10:00 - Đã gửi tin nhắn");

        let (args, kwargs) = build_message_post_payload(219058, &note);
        assert_eq!(args, json!([[219058]]));
        assert_eq!(kwargs["body"], note);
        assert_eq!(kwargs["message_type"], "comment");
        assert_eq!(kwargs["subtype_xmlid"], "mail.mt_note");
    }
}
