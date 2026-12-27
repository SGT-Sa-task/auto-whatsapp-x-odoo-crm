use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::{
    error::{AppError, AppResult},
    models::fb_share::{FbShareConfig, FbShareHistoryItem, FbShareStoreData},
};

const STORE_FILE: &str = "fb_share.json";
const MAX_HISTORY_ITEMS: usize = 200;

fn store_path(config_dir: &Path) -> PathBuf {
    config_dir.join(STORE_FILE)
}

pub fn validate_fanpage_url(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation(
            "Link fanpage Facebook không được để trống".to_string(),
        ));
    }
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err(AppError::Validation(
            "Link fanpage phải bắt đầu bằng https:// hoặc http://".to_string(),
        ));
    }
    if !lower.contains("facebook.com") && !lower.contains("fb.com") {
        return Err(AppError::Validation(
            "Link fanpage phải thuộc facebook.com hoặc fb.com".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn load_store(config_dir: &Path) -> AppResult<FbShareStoreData> {
    let path = store_path(config_dir);
    if !path.is_file() {
        return Ok(FbShareStoreData::default());
    }
    let raw = fs::read_to_string(&path)?;
    let data: FbShareStoreData = serde_json::from_str(&raw)?;
    Ok(data)
}

pub fn save_store(config_dir: &Path, data: &FbShareStoreData) -> AppResult<()> {
    fs::create_dir_all(config_dir)?;
    let path = store_path(config_dir);
    let json = serde_json::to_string_pretty(data)?;
    fs::write(path, json)?;
    Ok(())
}

pub fn save_config(config_dir: &Path, input: FbShareConfig) -> AppResult<FbShareConfig> {
    let fanpage_url = validate_fanpage_url(&input.fanpage_url)?;
    let profile_id = input.profile_id.trim().to_string();
    if profile_id.is_empty() {
        return Err(AppError::Validation(
            "Vui lòng chọn 1 Chrome Profile Facebook".to_string(),
        ));
    }

    let mut data = load_store(config_dir)?;
    let config = FbShareConfig {
        fanpage_url,
        profile_id,
    };
    data.config = config.clone();
    save_store(config_dir, &data)?;
    Ok(config)
}

/// Returns true if a previous successful share matches the same post key or URL.
pub fn is_duplicate_post(
    history: &[FbShareHistoryItem],
    post_key: Option<&str>,
    post_url: Option<&str>,
) -> bool {
    let key = post_key.map(str::trim).filter(|s| !s.is_empty());
    let url = post_url.map(str::trim).filter(|s| !s.is_empty());
    if key.is_none() && url.is_none() {
        return false;
    }

    history.iter().any(|item| {
        if !item.shared {
            return false;
        }
        let key_match = key.is_some() && item.post_key.as_deref() == key;
        let url_match = url.is_some() && item.post_url.as_deref() == url;
        key_match || url_match
    })
}

pub fn record_history_item(config_dir: &Path, item: FbShareHistoryItem) -> AppResult<()> {
    let mut data = load_store(config_dir)?;
    data.history.insert(0, item);
    if data.history.len() > MAX_HISTORY_ITEMS {
        data.history.truncate(MAX_HISTORY_ITEMS);
    }
    save_store(config_dir, &data)?;
    Ok(())
}

pub fn clear_history(config_dir: &Path) -> AppResult<()> {
    let mut data = load_store(config_dir)?;
    data.history.clear();
    save_store(config_dir, &data)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn sample_item(id: &str, post_key: Option<&str>, post_url: Option<&str>, shared: bool) -> FbShareHistoryItem {
        FbShareHistoryItem {
            id: id.to_string(),
            fanpage_url: "https://www.facebook.com/saigontrade".to_string(),
            profile_id: "p1".to_string(),
            post_key: post_key.map(String::from),
            post_url: post_url.map(String::from),
            shared_post_url: None,
            is_duplicate: false,
            liked: true,
            shared,
            audience_public_verified: true,
            status: if shared { "success".to_string() } else { "error".to_string() },
            error: None,
            error_code: None,
            ran_at: "2026-12-27T00:00:00Z".to_string(),
        }
    }

    #[test]
    fn validate_fanpage_url_checks_protocol_and_host() {
        assert!(validate_fanpage_url("https://www.facebook.com/saigontrade").is_ok());
        assert!(validate_fanpage_url("https://fb.com/saigontrade").is_ok());
        assert!(validate_fanpage_url("").is_err());
        assert!(validate_fanpage_url("facebook.com/saigontrade").is_err());
        assert!(validate_fanpage_url("https://example.com/page").is_err());
    }

    #[test]
    fn duplicate_detection_matches_only_shared_posts() {
        let history = vec![
            sample_item("1", Some("fb:posts:111"), Some("https://www.facebook.com/a/posts/111"), true),
            sample_item("2", Some("fb:posts:222"), None, false),
        ];
        assert!(is_duplicate_post(&history, Some("fb:posts:111"), None));
        assert!(is_duplicate_post(
            &history,
            None,
            Some("https://www.facebook.com/a/posts/111")
        ));
        assert!(!is_duplicate_post(&history, Some("fb:posts:222"), None));
        assert!(!is_duplicate_post(&history, Some("fb:posts:333"), None));
    }

    #[test]
    fn save_config_record_and_clear_history() {
        let tmp = TempDir::new().unwrap();
        let cfg_dir = tmp.path();

        let saved = save_config(
            cfg_dir,
            FbShareConfig {
                fanpage_url: "https://www.facebook.com/saigontrade".to_string(),
                profile_id: "profile-1".to_string(),
            },
        )
        .unwrap();
        assert_eq!(saved.profile_id, "profile-1");

        record_history_item(cfg_dir, sample_item("h1", Some("fb:posts:1"), None, true)).unwrap();
        record_history_item(cfg_dir, sample_item("h2", Some("fb:posts:2"), None, true)).unwrap();

        let loaded = load_store(cfg_dir).unwrap();
        assert_eq!(loaded.history.len(), 2);
        assert_eq!(loaded.history[0].id, "h2");

        clear_history(cfg_dir).unwrap();
        assert!(load_store(cfg_dir).unwrap().history.is_empty());
    }
}
