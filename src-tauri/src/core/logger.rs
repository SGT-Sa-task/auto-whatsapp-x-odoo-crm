use chrono::Local;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tracing_subscriber::fmt::MakeWriter;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::EnvFilter;

/// Returns whether debug-level logs are enabled for the current runtime.
/// Enabled automatically in debug builds, or in release builds when `SGT_LOG_DEBUG=1`/`true`.
pub fn is_debug_logging_enabled() -> bool {
    if cfg!(debug_assertions) {
        return true;
    }
    matches!(
        std::env::var("SGT_LOG_DEBUG")
            .ok()
            .map(|v| v.trim().to_ascii_lowercase())
            .as_deref(),
        Some("1") | Some("true")
    )
}

fn should_enable_tracing(debug_enabled: bool, has_rust_log: bool) -> bool {
    debug_enabled || has_rust_log
}

/// Returns the default `LOG_LEVEL` string passed to spawned Node sidecars.
pub fn sidecar_log_level() -> &'static str {
    if is_debug_logging_enabled() {
        "debug"
    } else {
        "info"
    }
}

fn should_write_shell_level(level: &str, debug_enabled: bool) -> bool {
    if debug_enabled {
        return true;
    }
    let upper = level.trim().to_ascii_uppercase();
    upper != "DEBUG" && upper != "TRACE"
}

#[derive(Clone)]
struct DevTraceFileWriter {
    file: Arc<Mutex<File>>,
}

impl DevTraceFileWriter {
    fn open(path: &Path) -> io::Result<Self> {
        let file = OpenOptions::new().create(true).append(true).open(path)?;
        Ok(Self {
            file: Arc::new(Mutex::new(file)),
        })
    }
}

struct DevTraceGuard<'a> {
    file: &'a Mutex<File>,
}

impl Write for DevTraceGuard<'_> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if let Ok(mut guard) = self.file.lock() {
            guard.write(buf)
        } else {
            Ok(buf.len())
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        if let Ok(mut guard) = self.file.lock() {
            guard.flush()
        } else {
            Ok(())
        }
    }
}

impl<'a> MakeWriter<'a> for DevTraceFileWriter {
    type Writer = DevTraceGuard<'a>;

    fn make_writer(&'a self) -> Self::Writer {
        DevTraceGuard { file: &self.file }
    }
}

/// Returns the path to the developer technical trace log file.
pub fn dev_trace_log_path(logs_dir: &Path) -> PathBuf {
    logs_dir.join("dev-trace.log")
}

/// Initializes `tracing` for developer technical diagnostics (stderr + `<logs_dir>/dev-trace.log`).
///
/// Automatically enabled in debug builds, or in release builds when `SGT_LOG_DEBUG=1`/`true`
/// or `RUST_LOG` is explicitly set. Safe to call repeatedly (`try_init`).
pub fn init_dev_tracing(logs_dir: &Path) {
    let has_rust_log = std::env::var_os("RUST_LOG").is_some();
    if !should_enable_tracing(is_debug_logging_enabled(), has_rust_log) {
        return;
    }

    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("auto_crm_lead_deal_lib=debug,auto_crm_lead_deal=debug,info"));

    let stderr_layer = tracing_subscriber::fmt::layer()
        .with_writer(io::stderr)
        .with_target(true)
        .with_thread_names(false);

    let _ = fs::create_dir_all(logs_dir);
    let trace_path = dev_trace_log_path(logs_dir);

    if let Ok(file_writer) = DevTraceFileWriter::open(&trace_path) {
        let file_layer = tracing_subscriber::fmt::layer()
            .with_writer(file_writer)
            .with_ansi(false)
            .with_target(true)
            .with_thread_names(true);

        let _ = tracing_subscriber::registry()
            .with(filter)
            .with(stderr_layer)
            .with(file_layer)
            .try_init();
    } else {
        let _ = tracing_subscriber::registry()
            .with(filter)
            .with(stderr_layer)
            .try_init();
    }
}

/// Appends a timestamped log line to `<logs_dir>/shell.log`.
/// Skips `DEBUG`/`TRACE` lines in production unless `SGT_LOG_DEBUG=1` is set.
pub fn log_shell(logs_dir: &Path, level: &str, message: &str) {
    if !should_write_shell_level(level, is_debug_logging_enabled()) {
        return;
    }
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

    #[test]
    fn filters_debug_levels_when_debug_disabled() {
        assert!(!should_write_shell_level("DEBUG", false));
        assert!(!should_write_shell_level("trace", false));
        assert!(should_write_shell_level("INFO", false));
        assert!(should_write_shell_level("WARN", false));
        assert!(should_write_shell_level("DEBUG", true));
    }

    #[test]
    fn enables_tracing_for_dev_or_explicit_rust_log() {
        assert!(should_enable_tracing(true, false));
        assert!(should_enable_tracing(false, true));
        assert!(!should_enable_tracing(false, false));
    }

    #[test]
    fn dev_trace_file_writer_appends_plain_lines() {
        let tmp = TempDir::new().unwrap();
        let path = dev_trace_log_path(tmp.path());
        let writer = DevTraceFileWriter::open(&path).unwrap();
        {
            let mut w = writer.make_writer();
            writeln!(w, "trace line 1").unwrap();
            writeln!(w, "trace line 2").unwrap();
            w.flush().unwrap();
        }
        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("trace line 1"));
        assert!(content.contains("trace line 2"));
    }
}
