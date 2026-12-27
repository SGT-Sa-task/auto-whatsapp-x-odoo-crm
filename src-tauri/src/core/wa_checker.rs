// use std::collections::HashMap;
// use std::path::Path;
// use std::time::Duration;

// use serde_json::{json, Value};

// use crate::{
//     core::client::request_evolution_api,
//     error::{AppError, AppResult},
//     models::{
//         wa_crm::{WaCheckerConfig, WaVerifyItem, WaVerifyStatus},
//         ConnectionConfig,
//     },
// };

// const DEFAULT_APIFY_BASE_URL: &str = "https://api.apify.com/v2";

// /// Normalizes a phone number by keeping digits only and stripping leading `00` international prefix.
// pub fn normalize_wa_phone(raw: &str) -> String {
//     let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
//     if let Some(stripped) = digits.strip_prefix("00") {
//         stripped.to_string()
//     } else {
//         digits
//     }
// }

// fn resolve_apify_settings(
//     cfg: &WaCheckerConfig,
//     env_path: Option<&Path>,
// ) -> (String, String) {
//     if let Some(path) = env_path {
//         if path.is_file() {
//             let _ = dotenvy::from_path(path);
//         }
//     }

//     let base_url = if !cfg.apify_base_url.trim().is_empty() {
//         cfg.apify_base_url.trim().trim_end_matches('/').to_string()
//     } else {
//         std::env::var("APIFY_BASE_URL")
//             .ok()
//             .map(|v| v.trim().trim_end_matches('/').to_string())
//             .filter(|v| !v.is_empty())
//             .unwrap_or_else(|| DEFAULT_APIFY_BASE_URL.to_string())
//     };

//     let token = if !cfg.apify_token.trim().is_empty() {
//         cfg.apify_token.trim().to_string()
//     } else {
//         std::env::var("APIFY_TOKEN")
//             .ok()
//             .map(|v| v.trim().to_string())
//             .unwrap_or_default()
//     };

//     (base_url, token)
// }

// /// Parses Apify `devscrapper~whatsapp-number-validator` array response into normalized `WaVerifyItem` list.
// /// Never treats `exists: null` or `status: "invalid"` as `Invalid` (no WhatsApp) — maps them to `Error`.
// pub fn parse_apify_items(
//     raw_items: &[Value],
//     requested_numbers: &[String],
// ) -> Vec<WaVerifyItem> {
//     let mut by_norm: HashMap<String, &Value> = HashMap::new();
//     for item in raw_items {
//         if let Some(p) = item.get("phone").and_then(Value::as_str) {
//             let norm = normalize_wa_phone(p);
//             if !norm.is_empty() {
//                 by_norm.insert(norm, item);
//             }
//         }
//     }

//     requested_numbers
//         .iter()
//         .map(|orig| {
//             let norm = normalize_wa_phone(orig);
//             let Some(item) = by_norm.get(&norm).copied() else {
//                 return WaVerifyItem {
//                     phone: orig.clone(),
//                     normalized_phone: norm,
//                     status: WaVerifyStatus::Error,
//                     jid: None,
//                     provider: "apify".to_string(),
//                     source: None,
//                     message: Some("Apify không trả về kết quả cho số này".to_string()),
//                 };
//             };

//             let item_status = item
//                 .get("status")
//                 .and_then(Value::as_str)
//                 .unwrap_or("")
//                 .trim()
//                 .to_ascii_lowercase();
//             let exists = item.get("exists").and_then(Value::as_bool);
//             let source = item
//                 .get("source")
//                 .and_then(Value::as_str)
//                 .map(|s| s.trim().to_string())
//                 .filter(|s| !s.is_empty());
//             let err_msg = item
//                 .get("error")
//                 .and_then(Value::as_str)
//                 .map(|s| s.trim().to_string())
//                 .filter(|s| !s.is_empty());

//             let (status, message) = if item_status == "invalid" || exists.is_none() {
//                 (
//                     WaVerifyStatus::Error,
//                     err_msg.or_else(|| {
//                         Some("Không thể xác thực số (định dạng không hợp lệ hoặc bị từ chối)".to_string())
//                     }),
//                 )
//             } else if exists == Some(true) {
//                 (WaVerifyStatus::Valid, None)
//             } else {
//                 (
//                     WaVerifyStatus::Invalid,
//                     Some("Số chưa đăng ký WhatsApp".to_string()),
//                 )
//             };

//             WaVerifyItem {
//                 phone: orig.clone(),
//                 normalized_phone: norm.clone(),
//                 status,
//                 jid: if status == WaVerifyStatus::Valid && !norm.is_empty() {
//                     Some(format!("{norm}@s.whatsapp.net"))
//                 } else {
//                     None
//                 },
//                 provider: "apify".to_string(),
//                 source,
//                 message,
//             }
//         })
//         .collect()
// }

// /// Adapter 1: Apify `devscrapper~whatsapp-number-validator`.
// pub fn check_via_apify(
//     numbers: &[String],
//     cfg: &WaCheckerConfig,
//     env_path: Option<&Path>,
// ) -> AppResult<Vec<WaVerifyItem>> {
//     let (base_url, token) = resolve_apify_settings(cfg, env_path);
//     if token.is_empty() {
//         return Err(AppError::Config(
//             "Thiếu APIFY_TOKEN để gọi Apify WhatsApp Checker".to_string(),
//         ));
//     }

//     let endpoint = format!(
//         "{base_url}/acts/devscrapper~whatsapp-number-validator/run-sync-get-dataset-items?memory=1024&timeout=300"
//     );
//     let normalized_inputs: Vec<String> = numbers
//         .iter()
//         .map(|n| {
//             let trimmed = n.trim();
//             if trimmed.starts_with('+') {
//                 trimmed.to_string()
//             } else {
//                 normalize_wa_phone(trimmed)
//             }
//         })
//         .collect();

//     let payload = json!({
//         "onlyWhatsappUsers": cfg.only_whatsapp_users,
//         "phoneNumbers": normalized_inputs,
//         "testMode": cfg.test_mode,
//     });

//     let agent = ureq::AgentBuilder::new()
//         .timeout_connect(Duration::from_secs(15))
//         .timeout(Duration::from_secs(60))
//         .build();

//     let response = agent
//         .post(&endpoint)
//         .set("Content-Type", "application/json; charset=utf-8")
//         .set("Authorization", &format!("Bearer {token}"))
//         .send_json(payload);

//     match response {
//         Ok(resp) => {
//             let text = resp.into_string().map_err(|e| {
//                 AppError::Network(format!("Không thể đọc phản hồi từ Apify: {e}"))
//             })?;
//             let parsed: Value = serde_json::from_str(&text).map_err(|e| AppError::Api {
//                 status: 200,
//                 message: format!("Phản hồi Apify không phải JSON hợp lệ: {e}"),
//             })?;
//             let arr = parsed.as_array().ok_or_else(|| AppError::Api {
//                 status: 200,
//                 message: "Phản hồi Apify không phải danh sách mảng".to_string(),
//             })?;
//             Ok(parse_apify_items(arr, numbers))
//         }
//         Err(ureq::Error::Status(status, _)) => Err(AppError::Api {
//             status,
//             message: format!("Apify trả về HTTP {status}"),
//         }),
//         Err(ureq::Error::Transport(err)) => {
//             Err(AppError::Network(format!("Lỗi kết nối mạng Apify: {err}")))
//         }
//     }
// }

// /// Parses Evolution API `/chat/whatsappNumbers/{instance}` response into normalized `WaVerifyItem` list.
// pub fn parse_evolution_items(
//     raw_items: &[Value],
//     requested_numbers: &[String],
// ) -> Vec<WaVerifyItem> {
//     let mut by_norm: HashMap<String, &Value> = HashMap::new();
//     for item in raw_items {
//         let candidate = item
//             .get("number")
//             .and_then(Value::as_str)
//             .or_else(|| item.get("jid").and_then(Value::as_str).and_then(|j| j.split('@').next()))
//             .unwrap_or("");
//         let norm = normalize_wa_phone(candidate);
//         if !norm.is_empty() {
//             by_norm.insert(norm, item);
//         }
//     }

//     requested_numbers
//         .iter()
//         .enumerate()
//         .map(|(idx, orig)| {
//             let norm = normalize_wa_phone(orig);
//             let matched = by_norm
//                 .get(&norm)
//                 .copied()
//                 .or_else(|| raw_items.get(idx));

//             let Some(item) = matched else {
//                 return WaVerifyItem {
//                     phone: orig.clone(),
//                     normalized_phone: norm,
//                     status: WaVerifyStatus::Error,
//                     jid: None,
//                     provider: "evolution".to_string(),
//                     source: None,
//                     message: Some("Evolution API không trả về kết quả kiểm tra".to_string()),
//                 };
//             };

//             let exists = item.get("exists").and_then(Value::as_bool).unwrap_or(false);
//             let jid = item
//                 .get("jid")
//                 .and_then(Value::as_str)
//                 .map(|s| s.trim().to_string())
//                 .filter(|s| !s.is_empty());

//             WaVerifyItem {
//                 phone: orig.clone(),
//                 normalized_phone: norm,
//                 status: if exists {
//                     WaVerifyStatus::Valid
//                 } else {
//                     WaVerifyStatus::Invalid
//                 },
//                 jid,
//                 provider: "evolution".to_string(),
//                 source: Some("live".to_string()),
//                 message: if exists {
//                     None
//                 } else {
//                     Some("Số chưa đăng ký WhatsApp".to_string())
//                 },
//             }
//         })
//         .collect()
// }

// /// Adapter 2: Evolution API `/chat/whatsappNumbers/{instance}`.
// pub fn check_via_evolution(
//     numbers: &[String],
//     evo_cfg: &ConnectionConfig,
//     instance_name: &str,
// ) -> AppResult<Vec<WaVerifyItem>> {
//     let clean_inst = instance_name.trim();
//     if clean_inst.is_empty() {
//         return Err(AppError::Validation(
//             "Chưa chọn WhatsApp Instance để kiểm tra số".to_string(),
//         ));
//     }

//     let clean_numbers: Vec<String> = numbers
//         .iter()
//         .map(|n| normalize_wa_phone(n))
//         .filter(|n| !n.is_empty())
//         .collect();
//     if clean_numbers.is_empty() {
//         return Err(AppError::Validation(
//             "Không có số điện thoại hợp lệ để kiểm tra".to_string(),
//         ));
//     }

//     let resp = request_evolution_api(
//         evo_cfg,
//         "POST",
//         &format!("/chat/whatsappNumbers/{clean_inst}"),
//         Some(json!({ "numbers": clean_numbers })),
//     )?;

//     let arr = resp.as_array().ok_or_else(|| AppError::Api {
//         status: 200,
//         message: "Evolution API không trả về danh sách mảng khi kiểm tra số".to_string(),
//     })?;

//     Ok(parse_evolution_items(arr, numbers))
// }

// /// Checks if a provider-level error should trigger fallback to the secondary provider.
// pub fn should_fallback(err: &AppError) -> bool {
//     matches!(
//         err,
//         AppError::Network(_) | AppError::Api { .. } | AppError::Auth(_) | AppError::Config(_)
//     )
// }

// /// Runs verification with automatic Fallback Chain (`primary_provider` -> secondary provider).
// pub fn verify_numbers_with_fallback(
//     numbers: &[String],
//     checker_cfg: &WaCheckerConfig,
//     evo_cfg: &ConnectionConfig,
//     env_path: Option<&Path>,
// ) -> AppResult<Vec<WaVerifyItem>> {
//     if numbers.is_empty() {
//         return Ok(Vec::new());
//     }

//     let primary_is_apify = !checker_cfg
//         .primary_provider
//         .trim()
//         .eq_ignore_ascii_case("evolution");

//     if primary_is_apify {
//         match check_via_apify(numbers, checker_cfg, env_path) {
//             Ok(items) => Ok(items),
//             Err(primary_err) if should_fallback(&primary_err) => {
//                 check_via_evolution(numbers, evo_cfg, &checker_cfg.evolution_instance).map_err(
//                     |fallback_err| {
//                         AppError::Other(format!(
//                             "Apify lỗi ({primary_err}); Fallback Evolution cũng thất bại ({fallback_err})"
//                         ))
//                     },
//                 )
//             }
//             Err(err) => Err(err),
//         }
//     } else {
//         match check_via_evolution(numbers, evo_cfg, &checker_cfg.evolution_instance) {
//             Ok(items) => Ok(items),
//             Err(primary_err) if should_fallback(&primary_err) => {
//                 check_via_apify(numbers, checker_cfg, env_path).map_err(|fallback_err| {
//                     AppError::Other(format!(
//                         "Evolution lỗi ({primary_err}); Fallback Apify cũng thất bại ({fallback_err})"
//                     ))
//                 })
//             }
//             Err(err) => Err(err),
//         }
//     }
// }

// #[cfg(test)]
// mod tests {
//     use super::*;

//     #[test]
//     fn test_normalize_wa_phone_strips_symbols_and_double_zero() {
//         assert_eq!(normalize_wa_phone("+65 8828-7802"), "6588287802");
//         assert_eq!(normalize_wa_phone("0084 912 345 678"), "84912345678");
//         assert_eq!(normalize_wa_phone("(84) 369566322"), "84369566322");
//     }

//     #[test]
//     fn test_parse_apify_items_handles_valid_invalid_and_null_error() {
//         let raw = vec![
//             json!({
//                 "phone": "+15558681494",
//                 "exists": true,
//                 "source": "cache",
//                 "status": "success",
//                 "error": null
//             }),
//             json!({
//                 "phone": "88634531700",
//                 "exists": false,
//                 "source": "cache",
//                 "status": "success",
//                 "error": null
//             }),
//             json!({
//                 "phone": "88812323",
//                 "exists": null,
//                 "source": null,
//                 "status": "invalid",
//                 "error": "Number could not be validated (invalid format or rejected by provider)."
//             }),
//         ];

//         let req = vec![
//             "+15558681494".to_string(),
//             "88634531700".to_string(),
//             "88812323".to_string(),
//         ];

//         let res = parse_apify_items(&raw, &req);
//         assert_eq!(res.len(), 3);
//         assert_eq!(res[0].status, WaVerifyStatus::Valid);
//         assert_eq!(res[0].jid.as_deref(), Some("15558681494@s.whatsapp.net"));
//         assert_eq!(res[0].provider, "apify");

//         assert_eq!(res[1].status, WaVerifyStatus::Invalid);
//         assert_eq!(res[1].jid, None);

//         // Must NOT treat status=invalid / exists=null as Invalid (no WhatsApp)
//         assert_eq!(res[2].status, WaVerifyStatus::Error);
//         assert!(res[2]
//             .message
//             .as_deref()
//             .unwrap_or("")
//             .contains("could not be validated"));
//     }

//     #[test]
//     fn test_should_fallback_only_for_provider_errors() {
//         assert!(should_fallback(&AppError::Api {
//             status: 429,
//             message: "Quota exceeded".to_string(),
//         }));
//         assert!(should_fallback(&AppError::Network("timeout".to_string())));
//         assert!(should_fallback(&AppError::Config("missing token".to_string())));
//         assert!(!should_fallback(&AppError::Validation("bad input".to_string())));
//     }
// }

mod apify_wa_checker;

pub use apify_wa_checker::{normalize_wa_phone, verify_numbers_with_fallback};
