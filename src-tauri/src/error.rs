use std::fmt;

use serde::Serialize;

/// Convenience result alias for backend operations.
pub type AppResult<T> = Result<T, AppError>;

/// Standardized error type serialized to the Tauri frontend.
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(tag = "kind", content = "message")]
pub enum AppError {
    Validation(String), // Lỗi Validation là lỗi khi dữ liệu đầu vào không hợp lệ
    Config(String),     // Lỗi Config là lỗi khi cấu hình không hợp lệ
    Network(String),    // Lỗi Network là lỗi khi mạng không ổn định
    Api { status: u16, message: String }, // Lỗi Api là lỗi khi gọi API không thành công
    Auth(String),       // Lỗi Auth là lỗi khi xác thực không thành công
    Io(String),         // Lỗi Io là lỗi khi đọc/ghi file không thành công
    State(String), // Lỗi State là lỗi khi app đang chạy nhưng không thể thực hiện một hành động nào đó
    Other(String), // Lỗi Other là lỗi khi không thể xác định được lỗi
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Validation(msg)
            | Self::Config(msg)
            | Self::Network(msg)
            | Self::Auth(msg)
            | Self::Io(msg)
            | Self::State(msg)
            | Self::Other(msg) => write!(f, "{msg}"),
            Self::Api { status, message } => write!(f, "Evolution API HTTP {status}: {message}"),
        }
    }
}

impl std::error::Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(err: serde_json::Error) -> Self {
        Self::Config(err.to_string())
    }
}

impl From<String> for AppError {
    fn from(msg: String) -> Self {
        Self::Other(msg)
    }
}

impl From<&str> for AppError {
    fn from(msg: &str) -> Self {
        Self::Other(msg.to_string())
    }
}
