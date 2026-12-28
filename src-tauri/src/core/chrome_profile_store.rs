use std::{
    fs,
    path::{Path, PathBuf},
};

use chrono::Utc;

use crate::{
    error::{AppError, AppResult},
    models::chrome_playwright::{ChromeProfile, CreateChromeProfileInput},
};

// Preserved filename for backward compatibility with existing saved Chrome profiles.
const PROFILES_FILE: &str = "fb_profiles.json";

fn profiles_file_path(config_dir: &Path) -> PathBuf {
    config_dir.join(PROFILES_FILE)
}

fn today_utc_date() -> String {
    Utc::now().format("%Y-%m-%d").to_string()
}

fn slugify_name(name: &str) -> String {
    let mut slug = String::new();
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
        } else if !slug.ends_with('-') && !slug.is_empty() {
            slug.push('-');
        }
    }
    let trimmed = slug.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "chrome-profile".to_string()
    } else {
        trimmed.chars().take(24).collect()
    }
}

pub fn load_profiles(config_dir: &Path) -> AppResult<Vec<ChromeProfile>> {
    let path = profiles_file_path(config_dir);
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path)?;
    let mut profiles: Vec<ChromeProfile> = serde_json::from_str(&raw)?;
    let today = today_utc_date();
    for p in &mut profiles {
        if p.last_run_date.as_deref() != Some(&today) {
            p.actions_today = 0;
        }
        p.status = "idle".to_string();
    }
    Ok(profiles)
}

pub fn save_profiles(config_dir: &Path, profiles: &[ChromeProfile]) -> AppResult<()> {
    fs::create_dir_all(config_dir)?;
    let path = profiles_file_path(config_dir);
    let json = serde_json::to_string_pretty(profiles)?;
    fs::write(path, json)?;
    Ok(())
}

pub fn create_profile(
    config_dir: &Path,
    chrome_profiles_dir: &Path,
    input: CreateChromeProfileInput,
) -> AppResult<ChromeProfile> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(AppError::Validation("Profile name cannot be empty".to_string()));
    }

    let mut profiles = load_profiles(config_dir)?;
    let id = format!("{}-{}", slugify_name(name), Utc::now().timestamp_millis());
    let profile_dir = chrome_profiles_dir.join(&id);
    fs::create_dir_all(&profile_dir)?;

    let profile = ChromeProfile {
        id,
        name: name.to_string(),
        user_data_dir: profile_dir.display().to_string(),
        notes: input.notes.trim().to_string(),
        daily_limit: input.daily_limit.unwrap_or(20).max(1),
        actions_today: 0,
        last_run_date: None,
        status: "idle".to_string(),
        created_at: Utc::now().to_rfc3339(),
    };

    profiles.push(profile.clone());
    save_profiles(config_dir, &profiles)?;
    Ok(profile)
}

pub fn delete_profile(config_dir: &Path, profile_id: &str) -> AppResult<()> {
    let mut profiles = load_profiles(config_dir)?;
    let idx = profiles
        .iter()
        .position(|p| p.id == profile_id)
        .ok_or_else(|| AppError::Validation(format!("Profile not found: {profile_id}")))?;
    let removed = profiles.remove(idx);
    save_profiles(config_dir, &profiles)?;

    let dir = PathBuf::from(&removed.user_data_dir);
    if dir.is_dir() {
        let _ = fs::remove_dir_all(dir);
    }
    Ok(())
}

pub fn get_profile(config_dir: &Path, profile_id: &str) -> AppResult<ChromeProfile> {
    let profiles = load_profiles(config_dir)?;
    profiles
        .into_iter()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| AppError::Validation(format!("Profile not found: {profile_id}")))
}

pub fn check_daily_quota(profile: &ChromeProfile) -> AppResult<()> {
    let today = today_utc_date();
    let used = if profile.last_run_date.as_deref() == Some(&today) {
        profile.actions_today
    } else {
        0
    };
    if used >= profile.daily_limit {
        return Err(AppError::Validation(format!(
            "Profile '{}' reached daily limit ({}/{})",
            profile.name, used, profile.daily_limit
        )));
    }
    Ok(())
}

pub fn record_actions(config_dir: &Path, profile_id: &str, count: u32) -> AppResult<()> {
    if count == 0 {
        return Ok(());
    }
    let mut profiles = load_profiles(config_dir)?;
    let today = today_utc_date();
    if let Some(p) = profiles.iter_mut().find(|p| p.id == profile_id) {
        if p.last_run_date.as_deref() != Some(&today) {
            p.actions_today = 0;
        }
        p.actions_today = p.actions_today.saturating_add(count);
        p.last_run_date = Some(today);
        save_profiles(config_dir, &profiles)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn create_list_quota_and_delete_profile() {
        let tmp = TempDir::new().unwrap();
        let cfg = tmp.path().join("config");
        let chrome_dir = tmp.path().join("chrome_profiles");

        let created = create_profile(
            &cfg,
            &chrome_dir,
            CreateChromeProfileInput {
                name: "Chrome Account 1".to_string(),
                notes: "Test".to_string(),
                daily_limit: Some(2),
            },
        )
        .unwrap();

        assert!(Path::new(&created.user_data_dir).is_dir());
        assert_eq!(created.daily_limit, 2);

        let list = load_profiles(&cfg).unwrap();
        assert_eq!(list.len(), 1);

        record_actions(&cfg, &created.id, 2).unwrap();
        let updated = get_profile(&cfg, &created.id).unwrap();
        assert_eq!(updated.actions_today, 2);
        assert!(check_daily_quota(&updated).is_err());

        delete_profile(&cfg, &created.id).unwrap();
        assert!(load_profiles(&cfg).unwrap().is_empty());
    }
}
