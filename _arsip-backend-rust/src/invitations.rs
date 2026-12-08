//! Undangan anggota proyek.
//!
//! Alur: pemilik proyek memasukkan email → server membuat token acak (hanya hash-nya disimpan) dan
//! mengirim tautan `/undangan?token=...` → penerima masuk/mendaftar dengan email yang SAMA (terverifikasi)
//! lalu menerima undangan → ia menjadi kolaborator proyek.
//!
//! Hak kolaborator: membuka dan mengubah data proyek (tugas, fitur, sprint, waktu, dst.).
//! Hanya pemilik yang boleh mengubah pengaturan proyek, menghapus proyek, serta mengelola undangan.

use crate::{
    auth::{hash_token, new_token, normalize_email, AuthUser},
    error::{AppError, AppResult},
    models::{Project, User},
    util::{log, ok, project_access, project_owner_only},
    AppState,
};
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::FromRow;
use uuid::Uuid;

/// Undangan berlaku selama ini.
const INVITE_TTL_DAYS: i64 = 7;
/// Jeda minimal sebelum undangan ke email yang sama bisa dikirim ulang.
const RESEND_COOLDOWN_SECS: i64 = 30;

fn invalid() -> AppError {
    AppError::BadRequest(
        "Undangan tidak valid, sudah dipakai, atau sudah kedaluwarsa. Minta pemilik proyek mengirim undangan baru."
            .into(),
    )
}

// ───────────────────────── Daftar akses ─────────────────────────

#[derive(Debug, Serialize, FromRow)]
pub struct Person {
    pub user_id: Uuid,
    pub name: String,
    pub email: String,
    pub joined_at: DateTime<Utc>,
    pub is_owner: bool,
}

#[derive(Debug, Serialize, FromRow)]
pub struct PendingInvite {
    pub id: Uuid,
    pub email: String,
    pub member_id: Option<Uuid>,
    pub invited_by_name: Option<String>,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct AccessInfo {
    is_owner: bool,
    people: Vec<Person>,
    /// Hanya terisi untuk pemilik proyek.
    invitations: Vec<PendingInvite>,
}

/// Siapa saja yang punya akses ke proyek, plus undangan yang masih tertunda (khusus pemilik).
pub async fn access(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
) -> AppResult<Json<AccessInfo>> {
    let project = project_access(&s.db, pid, user.0).await?;
    let is_owner = project.owner_id == user.0;

    let people = sqlx::query_as::<_, Person>(
        "SELECT u.id AS user_id, u.name, u.email, p.created_at AS joined_at, true AS is_owner
         FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = $1
         UNION ALL
         SELECT u.id AS user_id, u.name, u.email, c.created_at AS joined_at, false AS is_owner
         FROM project_collaborators c JOIN users u ON u.id = c.user_id WHERE c.project_id = $1
         ORDER BY is_owner DESC, name",
    )
    .bind(pid)
    .fetch_all(&s.db)
    .await?;

    let invitations = if is_owner {
        sqlx::query_as::<_, PendingInvite>(
            "SELECT i.id, i.email, i.member_id, u.name AS invited_by_name, i.created_at, i.expires_at
             FROM project_invitations i LEFT JOIN users u ON u.id = i.invited_by
             WHERE i.project_id = $1 AND i.accepted_at IS NULL
             ORDER BY i.created_at DESC",
        )
        .bind(pid)
        .fetch_all(&s.db)
        .await?
    } else {
        Vec::new()
    };

    Ok(Json(AccessInfo {
        is_owner,
        people,
        invitations,
    }))
}

// ───────────────────────── Mengundang ─────────────────────────

#[derive(Deserialize)]
pub struct InviteBody {
    pub email: String,
    /// Anggota proyek (catatan tim) yang akan dihubungkan ke akun orang ini.
    pub member_id: Option<Uuid>,
}

#[derive(Serialize)]
pub struct InviteResult {
    id: Uuid,
    email: String,
    /// Tautan undangan; bisa dibagikan manual bila email tidak terkirim.
    link: String,
    email_sent: bool,
}

/// Buat undangan baru (menggantikan undangan tertunda untuk email yang sama) lalu kirim emailnya.
async fn issue(
    s: &AppState,
    project: &Project,
    inviter: &User,
    email: &str,
    member_id: Option<Uuid>,
) -> AppResult<InviteResult> {
    let since = Utc::now() - Duration::seconds(RESEND_COOLDOWN_SECS);
    let recent: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM project_invitations
         WHERE project_id = $1 AND email = $2 AND accepted_at IS NULL AND created_at > $3)",
    )
    .bind(project.id)
    .bind(email)
    .bind(since)
    .fetch_one(&s.db)
    .await?;
    if recent {
        return Err(AppError::BadRequest(
            "Undangan untuk email ini baru saja dikirim. Tunggu sebentar lalu coba lagi.".into(),
        ));
    }

    let token = new_token();
    let expires = Utc::now() + Duration::days(INVITE_TTL_DAYS);

    let mut tx = s.db.begin().await?;
    sqlx::query(
        "DELETE FROM project_invitations WHERE project_id = $1 AND email = $2 AND accepted_at IS NULL",
    )
    .bind(project.id)
    .bind(email)
    .execute(&mut *tx)
    .await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO project_invitations (project_id, email, member_id, invited_by, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(project.id)
    .bind(email)
    .bind(member_id)
    .bind(inviter.id)
    .bind(hash_token(&token))
    .bind(expires)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;

    let email_sent = match s
        .mailer
        .send_invitation(&inviter.name, &project.name, email, &token)
        .await
    {
        Ok(sent) => sent,
        Err(e) => {
            tracing::error!("gagal mengirim email undangan ke {email}: {e}");
            false
        }
    };

    Ok(InviteResult {
        id,
        email: email.to_string(),
        link: s.mailer.invite_link(&token),
        email_sent,
    })
}

async fn load_user(s: &AppState, id: Uuid) -> AppResult<User> {
    Ok(sqlx::query_as::<_, User>("SELECT * FROM users WHERE id = $1")
        .bind(id)
        .fetch_one(&s.db)
        .await?)
}

pub async fn invite(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<InviteBody>,
) -> AppResult<Json<InviteResult>> {
    let project = project_owner_only(&s.db, pid, user.0).await?;
    let email = normalize_email(&b.email)?;
    let inviter = load_user(&s, user.0).await?;

    if inviter.email.trim().to_lowercase() == email {
        return Err(AppError::BadRequest(
            "Anda pemilik proyek ini, tidak perlu mengundang diri sendiri".into(),
        ));
    }

    let already: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM project_collaborators c JOIN users u ON u.id = c.user_id
         WHERE c.project_id = $1 AND lower(u.email) = $2)",
    )
    .bind(pid)
    .bind(&email)
    .fetch_one(&s.db)
    .await?;
    if already {
        return Err(AppError::Conflict(
            "Orang ini sudah menjadi anggota proyek".into(),
        ));
    }

    if let Some(mid) = b.member_id {
        let found: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM members WHERE id = $1 AND project_id = $2)",
        )
        .bind(mid)
        .bind(pid)
        .fetch_one(&s.db)
        .await?;
        if !found {
            return Err(AppError::BadRequest(
                "Anggota tidak ditemukan di proyek ini".into(),
            ));
        }
    }

    let result = issue(&s, &project, &inviter, &email, b.member_id).await?;
    log(&s.db, pid, user.0, &format!("mengundang {email} ke proyek")).await;
    Ok(Json(result))
}

#[derive(FromRow)]
struct InviteRecord {
    project_id: Uuid,
    email: String,
    member_id: Option<Uuid>,
}

/// Kirim ulang undangan tertunda (token baru; tautan lama hangus).
pub async fn resend(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<InviteResult>> {
    let rec = sqlx::query_as::<_, InviteRecord>(
        "SELECT project_id, email, member_id FROM project_invitations
         WHERE id = $1 AND accepted_at IS NULL",
    )
    .bind(id)
    .fetch_optional(&s.db)
    .await?
    .ok_or(AppError::NotFound)?;
    let project = project_owner_only(&s.db, rec.project_id, user.0).await?;
    let inviter = load_user(&s, user.0).await?;
    let result = issue(&s, &project, &inviter, &rec.email, rec.member_id).await?;
    Ok(Json(result))
}

/// Batalkan undangan yang belum diterima.
pub async fn revoke(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Value>> {
    let res = sqlx::query(
        "DELETE FROM project_invitations i USING projects p
         WHERE i.id = $1 AND p.id = i.project_id AND p.owner_id = $2 AND i.accepted_at IS NULL",
    )
    .bind(id)
    .bind(user.0)
    .execute(&s.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(ok())
}

// ───────────────────────── Menerima ─────────────────────────

#[derive(Deserialize)]
pub struct TokenBody {
    pub token: String,
}

#[derive(Serialize, FromRow)]
pub struct Preview {
    email: String,
    project_name: String,
    inviter_name: Option<String>,
}

fn clean_token(raw: &str) -> AppResult<&str> {
    let token = raw.trim();
    if token.is_empty() || token.len() > 128 {
        return Err(invalid());
    }
    Ok(token)
}

/// Isi undangan untuk halaman penerimaan. Tanpa login: tokennya sendiri adalah rahasia yang dikirim ke email.
pub async fn preview(
    State(s): State<AppState>,
    Json(b): Json<TokenBody>,
) -> AppResult<Json<Preview>> {
    let token = clean_token(&b.token)?;
    let row = sqlx::query_as::<_, Preview>(
        "SELECT i.email, p.name AS project_name, u.name AS inviter_name
         FROM project_invitations i
         JOIN projects p ON p.id = i.project_id
         LEFT JOIN users u ON u.id = i.invited_by
         WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now()",
    )
    .bind(hash_token(token))
    .fetch_optional(&s.db)
    .await?
    .ok_or_else(invalid)?;
    Ok(Json(row))
}

#[derive(FromRow)]
struct PendingRecord {
    id: Uuid,
    project_id: Uuid,
    email: String,
    member_id: Option<Uuid>,
    invited_by: Option<Uuid>,
}

#[derive(Serialize)]
pub struct Accepted {
    project_id: Uuid,
    project_name: String,
}

pub async fn accept(
    State(s): State<AppState>,
    user: AuthUser,
    Json(b): Json<TokenBody>,
) -> AppResult<Json<Accepted>> {
    let token = clean_token(&b.token)?;
    let me = load_user(&s, user.0).await?;

    let mut tx = s.db.begin().await?;
    let inv = sqlx::query_as::<_, PendingRecord>(
        "SELECT id, project_id, email, member_id, invited_by FROM project_invitations
         WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now() FOR UPDATE",
    )
    .bind(hash_token(token))
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(invalid)?;

    // Undangan hanya untuk pemilik alamat email yang diundang (email akun sudah terverifikasi).
    if me.email.trim().to_lowercase() != inv.email {
        return Err(AppError::Forbidden(format!(
            "Undangan ini ditujukan untuk {}, sedangkan Anda masuk sebagai {}. Keluar lalu masuk dengan email yang diundang.",
            inv.email, me.email
        )));
    }

    let project = sqlx::query_as::<_, Project>("SELECT * FROM projects WHERE id = $1")
        .bind(inv.project_id)
        .fetch_one(&mut *tx)
        .await?;

    if project.owner_id != me.id {
        sqlx::query(
            "INSERT INTO project_collaborators (project_id, user_id, added_by)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        )
        .bind(project.id)
        .bind(me.id)
        .bind(inv.invited_by)
        .execute(&mut *tx)
        .await?;
    }

    // Hubungkan akun ke anggota proyek: yang dipilih saat mengundang, atau yang emailnya sama.
    if let Some(mid) = inv.member_id {
        sqlx::query(
            "UPDATE members SET user_id = $1
             WHERE id = $2 AND project_id = $3 AND user_id IS NULL
               AND NOT EXISTS (SELECT 1 FROM members WHERE project_id = $3 AND user_id = $1)",
        )
        .bind(me.id)
        .bind(mid)
        .bind(project.id)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query(
        "UPDATE members SET user_id = $1
         WHERE id = (SELECT id FROM members
                     WHERE project_id = $2 AND user_id IS NULL AND lower(email) = $3
                     ORDER BY name LIMIT 1)
           AND NOT EXISTS (SELECT 1 FROM members WHERE project_id = $2 AND user_id = $1)",
    )
    .bind(me.id)
    .bind(project.id)
    .bind(&inv.email)
    .execute(&mut *tx)
    .await?;

    sqlx::query("UPDATE project_invitations SET accepted_at = now() WHERE id = $1")
        .bind(inv.id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    log(&s.db, project.id, me.id, "bergabung ke proyek").await;
    Ok(Json(Accepted {
        project_id: project.id,
        project_name: project.name,
    }))
}

// ───────────────────────── Mengeluarkan / keluar ─────────────────────────

/// Pemilik mengeluarkan seorang kolaborator, atau kolaborator keluar sendiri (`user_id` = dirinya).
pub async fn remove_collaborator(
    State(s): State<AppState>,
    user: AuthUser,
    Path((pid, uid)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<Value>> {
    let project = project_access(&s.db, pid, user.0).await?;
    if uid == project.owner_id {
        return Err(AppError::BadRequest(
            "Pemilik proyek tidak bisa dikeluarkan".into(),
        ));
    }
    if project.owner_id != user.0 && uid != user.0 {
        return Err(AppError::Forbidden(
            "Hanya pemilik proyek yang dapat mengeluarkan anggota lain".into(),
        ));
    }

    let mut tx = s.db.begin().await?;
    let res = sqlx::query("DELETE FROM project_collaborators WHERE project_id = $1 AND user_id = $2")
        .bind(pid)
        .bind(uid)
        .execute(&mut *tx)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    sqlx::query("UPDATE members SET user_id = NULL WHERE project_id = $1 AND user_id = $2")
        .bind(pid)
        .bind(uid)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let text = if uid == user.0 {
        "keluar dari proyek"
    } else {
        "mengeluarkan seorang anggota dari proyek"
    };
    log(&s.db, pid, user.0, text).await;
    Ok(ok())
}
