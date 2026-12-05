use std::fmt;

use serde::Serialize;

/// Convenience result alias for backend operations.
pub type AppResult<T> = Result<T, AppError>;

/// Standardized error type serialized to the Tauri frontend.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", content = "message")]
pub enum AppError {
    Validation(String),
    Config(String),
    Network(String),
    Api { status: u16, message: String },
    Auth(String),
    Io(String),
    State(String),
    Other(String),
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
