use chrono::Local;
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;

/// Recent client log snapshot returned to the Desktop UI.
#[derive(Debug, Clone, Serialize)]
pub struct RecentLogs {
    pub shell: String,
}

/// Appends a timestamped log line to `<logs_dir>/shell.log`.
pub fn log_shell(logs_dir: &Path, level: &str, message: &str) {
    let _ = fs::create_dir_all(logs_dir);
    let path = logs_dir.join("shell.log");
    let ts = Local::now().format("%Y-%m-%d %H:%M:%S");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "[{ts}] [{level}] {message}");
    }
}

/// Reads up to the last `max_lines` lines from a log file.
pub fn read_log_tail(path: &Path, max_lines: usize) -> String {
    let Ok(content) = fs::read_to_string(path) else {
        return String::new();
    };
    let lines: Vec<&str> = content.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    lines[start..].join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn logs_and_reads_shell_tail() {
        let tmp = TempDir::new().unwrap();
        log_shell(tmp.path(), "INFO", "hello");
        log_shell(tmp.path(), "WARN", "world");
        let tail = read_log_tail(&tmp.path().join("shell.log"), 1);
        assert!(tail.contains("[WARN] world"));
        assert!(!tail.contains("hello"));
    }
}
