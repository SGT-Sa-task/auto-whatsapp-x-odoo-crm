use std::{
    fs,
    path::{Path, PathBuf},
};

use serde_json::{json, Value};

use crate::{
    core::{odoo_web_client::call_kw, sgt_comment_store::tmp_media_dir},
    error::{AppError, AppResult},
    models::sgt_comment::{SgtCommentContent, SgtCommentMedia, SgtCommentTask},
};

#[derive(Debug, Clone)]
pub struct TaskReportSchema {
    pub target_field: String,
    pub remaining_field: String,
    pub line_model: String,
    pub task_field: String,
    pub link_field: String,
    pub title_field: Option<String>,
    pub done_approval_field: Option<String>,
    pub request_done_method: Option<String>,
}

fn str_field(obj: &Value, keys: &[&str]) -> String {
    for key in keys {
        if let Some(s) = obj.get(*key).and_then(Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    String::new()
}

fn opt_str_field(obj: &Value, keys: &[&str]) -> Option<String> {
    let s = str_field(obj, keys);
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn i64_field(obj: &Value, keys: &[&str]) -> Option<i64> {
    for key in keys {
        if let Some(v) = obj.get(*key) {
            if let Some(id) = v.as_i64() {
                return Some(id);
            }
            if let Some(arr) = v.as_array() {
                if let Some(id) = arr.first().and_then(Value::as_i64) {
                    return Some(id);
                }
            }
        }
    }
    None
}

fn u32_field(obj: &Value, keys: &[&str]) -> u32 {
    for key in keys {
        if let Some(n) = obj.get(*key).and_then(Value::as_u64) {
            return n as u32;
        }
    }
    0
}

pub fn parse_tasks_response(value: &Value) -> Vec<SgtCommentTask> {
    let Some(rows) = value.as_array() else {
        return Vec::new();
    };
    rows.iter()
        .filter_map(|row| {
            let id = i64_field(row, &["id", "task_id"])?;
            let project_name = row
                .get("project")
                .and_then(Value::as_str)
                .map(|s| s.to_string())
                .or_else(|| {
                    row.get("project_id")
                        .and_then(Value::as_array)
                        .and_then(|a| a.get(1))
                        .and_then(Value::as_str)
                        .map(|s| s.to_string())
                })
                .unwrap_or_default();

            let completed = row
                .get("completed")
                .and_then(Value::as_bool)
                .unwrap_or_else(|| {
                    matches!(
                        row.get("state").and_then(Value::as_str),
                        Some("1_done") | Some("1_canceled")
                    )
                });

            Some(SgtCommentTask {
                id,
                name: str_field(row, &["name", "title"]),
                project_id: i64_field(row, &["projectId", "project_id"]),
                project: project_name,
                post_url: str_field(row, &["postUrl", "post_url"]),
                post_id: str_field(row, &["postId", "post_id"]),
                gb_sync_id: opt_str_field(row, &["gbSyncId", "gb_sync_id"]),
                rolls: u32_field(row, &["rolls"]),
                max_rolls: u32_field(row, &["maxRolls", "max_rolls"]),
                completed,
                comment_url: opt_str_field(row, &["commentUrl", "comment_url"]),
                create_date: opt_str_field(row, &["create_date", "createDate"]),
            })
        })
        .collect()
}

pub fn parse_contents_response(value: &Value) -> Vec<SgtCommentContent> {
    let arr = value
        .as_array()
        .or_else(|| value.get("contents").and_then(Value::as_array))
        .or_else(|| value.get("items").and_then(Value::as_array));
    let Some(rows) = arr else {
        return Vec::new();
    };
    rows.iter()
        .filter_map(|row| {
            let id = i64_field(row, &["id", "postId", "post_id"])?;
            let text = str_field(row, &["text", "content", "body"]);
            let media = row
                .get("media")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|m| {
                            let mid = i64_field(m, &["id"])?;
                            Some(SgtCommentMedia {
                                id: mid,
                                name: str_field(m, &["name", "filename"]),
                                media_type: {
                                    let t = str_field(m, &["type", "media_type"]);
                                    if t.is_empty() {
                                        "image".to_string()
                                    } else {
                                        t
                                    }
                                },
                                mime_type: opt_str_field(
                                    m,
                                    &["mimetype", "mime_type", "content_type"],
                                ),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();

            Some(SgtCommentContent { id, text, media })
        })
        .collect()
}

pub fn fetch_my_tasks(
    base_url: &str,
    session_id: &str,
    days: u32,
) -> AppResult<Vec<SgtCommentTask>> {
    let res = call_kw(
        base_url,
        session_id,
        "project.task",
        "sgt_comment_my_tasks",
        json!([]),
        json!({ "days": days }),
    )?;
    Ok(parse_tasks_response(&res))
}

pub fn fetch_task_contents(
    base_url: &str,
    session_id: &str,
    task_id: i64,
    limit: usize,
) -> AppResult<Vec<SgtCommentContent>> {
    let res = call_kw(
        base_url,
        session_id,
        "project.task",
        "sgt_comment_contents",
        json!([[task_id]]),
        json!({ "limit": limit }),
    )?;
    tracing::debug!(
        task_id,
        payload = %serde_json::to_string(&res).unwrap_or_default(),
        "Fetched sgt_comment_contents"
    );
    Ok(parse_contents_response(&res))
}

fn extension_for_mime(mime: &str, fallback_type: &str) -> &'static str {
    let lower = mime.to_ascii_lowercase();
    if lower.contains("png") {
        "png"
    } else if lower.contains("jpeg") || lower.contains("jpg") {
        "jpg"
    } else if lower.contains("webp") {
        "webp"
    } else if lower.contains("gif") {
        "gif"
    } else if lower.contains("mp4") || fallback_type == "video" {
        "mp4"
    } else if lower.contains("webm") {
        "webm"
    } else {
        "bin"
    }
}

fn decode_base64(input: &str) -> AppResult<Vec<u8>> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let clean: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);
    for chunk in clean.chunks(4) {
        if chunk.len() < 2 {
            break;
        }
        let a = val(chunk[0]).ok_or_else(|| AppError::Config("Base64 không hợp lệ".to_string()))?;
        let b = val(chunk[1]).ok_or_else(|| AppError::Config("Base64 không hợp lệ".to_string()))?;
        out.push((a << 2) | (b >> 4));
        if chunk.len() > 2 && chunk[2] != b'=' {
            let c =
                val(chunk[2]).ok_or_else(|| AppError::Config("Base64 không hợp lệ".to_string()))?;
            out.push((b << 4) | (c >> 2));
            if chunk.len() > 3 && chunk[3] != b'=' {
                let d = val(chunk[3])
                    .ok_or_else(|| AppError::Config("Base64 không hợp lệ".to_string()))?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

pub fn decode_media_response(res: &Value, fallback_type: &str) -> AppResult<(Vec<u8>, &'static str)> {
    let b64 = res
        .get("data")
        .and_then(Value::as_str)
        .or_else(|| res.get("datas").and_then(Value::as_str))
        .or_else(|| res.as_str())
        .ok_or_else(|| AppError::Api {
            status: 200,
            message: "Media không có dữ liệu base64".to_string(),
        })?;

    let mime = res
        .get("mimetype")
        .and_then(Value::as_str)
        .unwrap_or("image/png");

    let bytes = decode_base64(b64.trim())?;
    let ext = extension_for_mime(mime, fallback_type);
    Ok((bytes, ext))
}

pub fn fetch_content_media_to_file(
    base_url: &str,
    session_id: &str,
    temp_dir: &Path,
    task_id: i64,
    media: &SgtCommentMedia,
) -> AppResult<PathBuf> {
    let res = call_kw(
        base_url,
        session_id,
        "project.task",
        "sgt_comment_content_media",
        json!([[task_id], media.id]),
        json!({}),
    )?;

    let (bytes, mut ext) = decode_media_response(&res, &media.media_type).map_err(|e| match e {
        AppError::Api { status, .. } => AppError::Api {
            status,
            message: format!("Media {} không có dữ liệu base64", media.id),
        },
        other => other,
    })?;
    if res.get("mimetype").is_none() {
        if let Some(ref fallback_mime) = media.mime_type {
            ext = extension_for_mime(fallback_mime, &media.media_type);
        }
    }

    let dir = tmp_media_dir(temp_dir);
    fs::create_dir_all(&dir)?;
    let file_path = dir.join(format!("task_{task_id}_media_{}.{ext}", media.id));
    fs::write(&file_path, bytes)?;
    Ok(file_path)
}

pub fn reroll_task(
    base_url: &str,
    session_id: &str,
    task_id: i64,
    reason: &str,
) -> AppResult<Value> {
    call_kw(
        base_url,
        session_id,
        "project.task",
        "sgt_comment_reroll",
        json!([[task_id]]),
        json!({ "reason": reason }),
    )
}

pub fn submit_comment_link(
    base_url: &str,
    session_id: &str,
    task_id: i64,
    comment_url: &str,
) -> AppResult<Value> {
    call_kw(
        base_url,
        session_id,
        "project.task",
        "sgt_comment_submit",
        json!([[task_id], comment_url]),
        json!({}),
    )
}

fn find_field_name(
    fields: &serde_json::Map<String, Value>,
    labels: &[&str],
    allowed_types: &[&str],
) -> Option<String> {
    for (name, meta) in fields {
        let ftype = meta.get("type").and_then(Value::as_str).unwrap_or("");
        if !allowed_types.contains(&ftype) {
            continue;
        }
        let label = meta
            .get("string")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        if labels.iter().any(|l| label == *l) {
            return Some(name.clone());
        }
    }
    None
}

pub fn detect_task_report(base_url: &str, session_id: &str) -> AppResult<TaskReportSchema> {
    let task_fields_val = call_kw(
        base_url,
        session_id,
        "project.task",
        "fields_get",
        json!([]),
        json!({ "attributes": ["string", "type", "relation", "relation_field"] }),
    )?;
    let fields = task_fields_val.as_object().ok_or_else(|| AppError::Api {
        status: 200,
        message: "Social360 fields_get không trả về object".to_string(),
    })?;

    let numeric = &["integer", "float", "monetary"];
    let target_field = find_field_name(fields, &["report target"], numeric).ok_or_else(|| {
        AppError::Config("Không tìm thấy field Report Target trên Social360".to_string())
    })?;
    let remaining_field =
        find_field_name(fields, &["report remaining"], numeric).ok_or_else(|| {
            AppError::Config("Không tìm thấy field Report Remaining trên Social360".to_string())
        })?;

    let done_approval_field = fields
        .keys()
        .find(|k| {
            k.as_str() == "s360_done_approval_state" || k.as_str() == "sgt_done_approval_state"
        })
        .cloned();
    let request_done_method = done_approval_field.as_ref().map(|k| {
        let prefix = k.split('_').next().unwrap_or("s360");
        format!("action_{prefix}_request_done")
    });

    for (_fname, meta) in fields {
        if meta.get("type").and_then(Value::as_str) != Some("one2many") {
            continue;
        }
        let relation = meta.get("relation").and_then(Value::as_str).unwrap_or("");
        let task_field = meta
            .get("relation_field")
            .and_then(Value::as_str)
            .unwrap_or("");
        let label = meta
            .get("string")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_ascii_lowercase();
        let is_market_research = relation.to_ascii_lowercase().contains("market")
            && relation.to_ascii_lowercase().contains("research")
            || label.contains("market research");
        if !is_market_research || task_field.is_empty() {
            continue;
        }

        let line_fields_val = call_kw(
            base_url,
            session_id,
            relation,
            "fields_get",
            json!([]),
            json!({ "attributes": ["string", "type"] }),
        )?;
        let Some(line_fields) = line_fields_val.as_object() else {
            continue;
        };
        let text_types = &["char", "text", "html"];
        let link_field = find_field_name(
            line_fields,
            &["description / link", "description/link", "description"],
            text_types,
        )
        .or_else(|| {
            ["note", "description", "link", "url"]
                .iter()
                .find(|k| line_fields.contains_key(**k))
                .map(|k| (*k).to_string())
        });
        let Some(link_field) = link_field else {
            continue;
        };
        let title_field = find_field_name(
            line_fields,
            &["title / note", "title/note", "title"],
            &["char", "text"],
        )
        .or_else(|| {
            if line_fields.contains_key("name") {
                Some("name".to_string())
            } else {
                None
            }
        });

        return Ok(TaskReportSchema {
            target_field,
            remaining_field,
            line_model: relation.to_string(),
            task_field: task_field.to_string(),
            link_field,
            title_field,
            done_approval_field,
            request_done_method,
        });
    }

    Err(AppError::Config(
        "Không tìm thấy bảng Market Research Report có cột Description / Link trên Social360"
            .to_string(),
    ))
}

pub fn find_twin_task_id(
    base_url: &str,
    session_id: &str,
    gb_sync_id: &str,
) -> AppResult<Option<i64>> {
    let trimmed = gb_sync_id.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let res = call_kw(
        base_url,
        session_id,
        "project.task",
        "search_read",
        json!([[["gb_sync_id", "=", trimmed]]]),
        json!({ "fields": ["id"], "limit": 1 }),
    )?;
    Ok(res
        .as_array()
        .and_then(|rows| rows.first())
        .and_then(|row| row.get("id"))
        .and_then(Value::as_i64))
}

pub fn has_report_line(
    base_url: &str,
    session_id: &str,
    schema: &TaskReportSchema,
    twin_task_id: i64,
    comment_url: &str,
) -> AppResult<bool> {
    let res = call_kw(
        base_url,
        session_id,
        &schema.line_model,
        "search_read",
        json!([[
            [schema.task_field, "=", twin_task_id],
            [schema.link_field, "=", comment_url]
        ]]),
        json!({ "fields": ["id"], "limit": 1 }),
    )?;
    Ok(res.as_array().map(|rows| !rows.is_empty()).unwrap_or(false))
}

pub fn add_report_line(
    base_url: &str,
    session_id: &str,
    schema: &TaskReportSchema,
    twin_task_id: i64,
    comment_url: &str,
    title: &str,
) -> AppResult<()> {
    let mut values = serde_json::Map::new();
    values.insert(schema.task_field.clone(), json!(twin_task_id));
    values.insert(schema.link_field.clone(), json!(comment_url));
    if let Some(ref tf) = schema.title_field {
        values.insert(tf.clone(), json!(title));
    }
    call_kw(
        base_url,
        session_id,
        &schema.line_model,
        "create",
        json!([[Value::Object(values)]]),
        json!({}),
    )?;
    Ok(())
}

pub fn close_task_if_full(
    base_url: &str,
    session_id: &str,
    schema: &TaskReportSchema,
    twin_task_id: i64,
) -> AppResult<bool> {
    let mut fields = vec![
        "id",
        "state",
        schema.target_field.as_str(),
        schema.remaining_field.as_str(),
    ];
    if let Some(ref approval) = schema.done_approval_field {
        fields.push(approval.as_str());
    }
    let res = call_kw(
        base_url,
        session_id,
        "project.task",
        "search_read",
        json!([[["id", "=", twin_task_id]]]),
        json!({ "fields": fields, "limit": 1 }),
    )?;
    let Some(row) = res.as_array().and_then(|a| a.first()) else {
        return Ok(false);
    };
    let state = row.get("state").and_then(Value::as_str).unwrap_or("");
    if state == "1_done" || state == "1_canceled" {
        return Ok(false);
    }
    let target = row
        .get(&schema.target_field)
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    let remaining = row
        .get(&schema.remaining_field)
        .and_then(Value::as_f64)
        .unwrap_or(1.0);
    if target <= 0.0 || remaining > 0.0 {
        return Ok(false);
    }

    match call_kw(
        base_url,
        session_id,
        "project.task",
        "write",
        json!([[twin_task_id], { "state": "1_done" }]),
        json!({}),
    ) {
        Ok(_) => Ok(true),
        Err(AppError::Api { message, .. }) if message.to_ascii_lowercase().contains("done") => {
            if let Some(ref method) = schema.request_done_method {
                call_kw(
                    base_url,
                    session_id,
                    "project.task",
                    method,
                    json!([[twin_task_id]]),
                    json!({}),
                )?;
                return Ok(true);
            }
            Ok(false)
        }
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sgt_tasks_and_contents() {
        let tasks_val = json!([
            {
                "id": 101,
                "name": "Comment task A",
                "projectId": 7,
                "project": "Proj Alpha",
                "postUrl": "https://www.facebook.com/groups/123/posts/456",
                "postId": "456",
                "gbSyncId": "SYNC-9",
                "rolls": 1,
                "maxRolls": 3,
                "completed": false
            }
        ]);
        let tasks = parse_tasks_response(&tasks_val);
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].id, 101);
        assert_eq!(tasks[0].project_id, Some(7));
        assert_eq!(tasks[0].gb_sync_id.as_deref(), Some("SYNC-9"));
        assert_eq!(tasks[0].max_rolls, 3);

        let contents_val = json!([
            {
                "id": 22,
                "text": "Bài viết hay quá!",
                "media": [{ "id": 5, "name": "pic.png", "type": "image", "mimetype": "image/png" }]
            }
        ]);
        let contents = parse_contents_response(&contents_val);
        assert_eq!(contents.len(), 1);
        assert_eq!(contents[0].media.len(), 1);
        assert_eq!(contents[0].media[0].media_type, "image");

        // Real SGT payload shape uses `postId` and `content` wrapped in `{ contents: [...] }`
        let real_sgt_val = json!({
            "contents": [
                {
                    "content": "Nội dung bài XINYANG",
                    "media": [{ "id": 554, "name": "Ảnh", "type": "image" }],
                    "postId": 547,
                    "title": "XINYANG Content Post"
                }
            ],
            "project": "XINYANG",
            "total": 17
        });
        let real_contents = parse_contents_response(&real_sgt_val);
        assert_eq!(real_contents.len(), 1);
        assert_eq!(real_contents[0].id, 547);
        assert_eq!(real_contents[0].text, "Nội dung bài XINYANG");
        assert_eq!(real_contents[0].media[0].id, 554);
    }

    #[test]
    fn decodes_sgt_content_media_response_with_empty_name() {
        // Real sgt_comment_content_media response shape (1x1 transparent PNG)
        let res = json!({
            "name": "",
            "type": "image",
            "mimetype": "image/png",
            "data": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
        });
        let (bytes, ext) = decode_media_response(&res, "image").expect("should decode png");
        assert_eq!(ext, "png");
        assert!(bytes.starts_with(&[0x89, b'P', b'N', b'G']));
    }
}
