use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

#[derive(Debug)]
pub enum AppError {
    NotFound,
    Unauthorized,
    BadRequest(String),
    Conflict(String),
    /// Kata sandi benar, tetapi email belum diverifikasi (HTTP 403, code `email_not_verified`).
    EmailNotVerified(String),
    /// Akun dikenali tetapi tidak berhak (HTTP 403).
    Forbidden(String),
    Internal(String),
}

pub type AppResult<T> = Result<T, AppError>;

impl From<sqlx::Error> for AppError {
    fn from(e: sqlx::Error) -> Self {
        match &e {
            sqlx::Error::RowNotFound => AppError::NotFound,
            sqlx::Error::Database(db) if db.is_unique_violation() => {
                AppError::Conflict("Data tersebut sudah ada atau bentrok dengan data lain".into())
            }
            _ => {
                tracing::error!("kesalahan database: {e}");
                AppError::Internal("Terjadi kesalahan pada database".into())
            }
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, msg, code) = match self {
            AppError::NotFound => (StatusCode::NOT_FOUND, "Data tidak ditemukan".to_string(), None),
            AppError::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                "Silakan masuk terlebih dahulu".to_string(),
                None,
            ),
            AppError::BadRequest(m) => (StatusCode::BAD_REQUEST, m, None),
            AppError::Conflict(m) => (StatusCode::CONFLICT, m, None),
            AppError::EmailNotVerified(m) => (StatusCode::FORBIDDEN, m, Some("email_not_verified")),
            AppError::Forbidden(m) => (StatusCode::FORBIDDEN, m, None),
            AppError::Internal(m) => (StatusCode::INTERNAL_SERVER_ERROR, m, None),
        };
        let body = match code {
            Some(c) => json!({ "error": msg, "code": c }),
            None => json!({ "error": msg }),
        };
        (status, Json(body)).into_response()
    }
}

/// Pastikan teks wajib terisi.
pub fn need(value: &str, label: &str) -> AppResult<()> {
    if value.trim().is_empty() {
        Err(AppError::BadRequest(format!("{label} wajib diisi")))
    } else {
        Ok(())
    }
}
