use crate::{
    error::{AppError, AppResult},
    models::Project,
};
use sqlx::PgPool;
use uuid::Uuid;

/// Syarat akses: pemilik proyek, atau orang yang sudah menerima undangan ke proyek itu.
/// `$1` = id proyek (atau kolom penghubungnya), `$2` = id pengguna.
const ACCESS_SQL: &str = "(p.owner_id = $2 OR EXISTS \
    (SELECT 1 FROM project_collaborators pc WHERE pc.project_id = p.id AND pc.user_id = $2))";

/// Pastikan proyek ada dan pengguna ini berhak mengaksesnya (pemilik atau anggota yang diundang).
pub async fn project_access(db: &PgPool, project_id: Uuid, user: Uuid) -> AppResult<Project> {
    let sql = format!("SELECT p.* FROM projects p WHERE p.id = $1 AND {ACCESS_SQL}");
    sqlx::query_as::<_, Project>(&sql)
        .bind(project_id)
        .bind(user)
        .fetch_optional(db)
        .await?
        .ok_or(AppError::NotFound)
}

/// Seperti `project_access`, tetapi hanya untuk pemilik proyek (kelola undangan dan akses).
pub async fn project_owner_only(db: &PgPool, project_id: Uuid, user: Uuid) -> AppResult<Project> {
    sqlx::query_as::<_, Project>("SELECT * FROM projects WHERE id = $1 AND owner_id = $2")
        .bind(project_id)
        .bind(user)
        .fetch_optional(db)
        .await?
        .ok_or_else(|| {
            AppError::Forbidden("Hanya pemilik proyek yang dapat melakukan ini".into())
        })
}

/// Untuk resource anak (tugas, fitur, dst.): kembalikan project_id bila pengguna berhak mengaksesnya.
/// `table` selalu konstanta dari kode, bukan input pengguna.
pub async fn child_project(
    db: &PgPool,
    table: &'static str,
    id: Uuid,
    user: Uuid,
) -> AppResult<Uuid> {
    let sql = format!(
        "SELECT c.project_id FROM {table} c JOIN projects p ON p.id = c.project_id WHERE c.id = $1 AND {ACCESS_SQL}"
    );
    sqlx::query_scalar::<_, Uuid>(&sql)
        .bind(id)
        .bind(user)
        .fetch_optional(db)
        .await?
        .ok_or(AppError::NotFound)
}

/// Catat aktivitas; kegagalan pencatatan tidak boleh menggagalkan permintaan utama.
pub async fn log(db: &PgPool, project_id: Uuid, user: Uuid, text: &str) {
    let res = sqlx::query("INSERT INTO activity (project_id, user_id, text) VALUES ($1, $2, $3)")
        .bind(project_id)
        .bind(user)
        .bind(text)
        .execute(db)
        .await;
    if let Err(e) = res {
        tracing::warn!("gagal mencatat aktivitas: {e}");
    }
}

pub fn ok() -> axum::Json<serde_json::Value> {
    axum::Json(serde_json::json!({ "ok": true }))
}

/// Membuat handler DELETE generik untuk tabel yang punya kolom project_id.
macro_rules! delete_handler {
    ($name:ident, $table:literal) => {
        pub async fn $name(
            axum::extract::State(s): axum::extract::State<$crate::AppState>,
            user: $crate::auth::AuthUser,
            axum::extract::Path(id): axum::extract::Path<uuid::Uuid>,
        ) -> $crate::error::AppResult<axum::Json<serde_json::Value>> {
            $crate::util::child_project(&s.db, $table, id, user.0).await?;
            sqlx::query(concat!("DELETE FROM ", $table, " WHERE id = $1"))
                .bind(id)
                .execute(&s.db)
                .await?;
            Ok($crate::util::ok())
        }
    };
}
pub(crate) use delete_handler;
