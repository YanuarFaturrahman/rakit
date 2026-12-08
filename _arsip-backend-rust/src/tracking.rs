use crate::{
    auth::AuthUser,
    error::{need, AppError, AppResult},
    models::*,
    util::{child_project, delete_handler, project_access},
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{NaiveDate, NaiveTime};
use serde::Deserialize;
use uuid::Uuid;

// ───────────────────────── Waktu ─────────────────────────

#[derive(Deserialize)]
pub struct RangeQuery {
    pub from: Option<NaiveDate>,
    pub to: Option<NaiveDate>,
}

const TIME_SELECT: &str = "SELECT te.*, t.title AS task_title, p.name AS project_name
     FROM time_entries te
     LEFT JOIN tasks t ON t.id = te.task_id
     JOIN projects p ON p.id = te.project_id";

pub async fn list_time(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Query(q): Query<RangeQuery>,
) -> AppResult<Json<Vec<TimeRow>>> {
    project_access(&s.db, pid, user.0).await?;
    let sql = format!(
        "{TIME_SELECT} WHERE te.project_id = $1
           AND ($2::date IS NULL OR te.work_date >= $2)
           AND ($3::date IS NULL OR te.work_date <= $3)
         ORDER BY te.work_date DESC, te.id LIMIT 1000"
    );
    let rows = sqlx::query_as::<_, TimeRow>(&sql)
        .bind(pid)
        .bind(q.from)
        .bind(q.to)
        .fetch_all(&s.db)
        .await?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
pub struct TimeBody {
    pub task_id: Option<Uuid>,
    pub member_id: Option<Uuid>,
    pub work_date: NaiveDate,
    pub minutes: Option<i32>,
    pub note: Option<String>,
}

async fn belongs(
    db: &sqlx::PgPool,
    table: &'static str,
    id: Option<Uuid>,
    pid: Uuid,
) -> AppResult<()> {
    if let Some(id) = id {
        let sql = format!("SELECT 1 FROM {table} WHERE id = $1 AND project_id = $2");
        let found = sqlx::query_scalar::<_, i32>(&sql)
            .bind(id)
            .bind(pid)
            .fetch_optional(db)
            .await?;
        if found.is_none() {
            return Err(AppError::BadRequest(
                "Referensi data tidak valid untuk proyek ini".into(),
            ));
        }
    }
    Ok(())
}

pub async fn log_time(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<TimeBody>,
) -> AppResult<Json<TimeRow>> {
    project_access(&s.db, pid, user.0).await?;
    let minutes = b.minutes.unwrap_or(0);
    if !(1..=1440).contains(&minutes) {
        return Err(AppError::BadRequest(
            "Durasi harus antara 1 menit dan 24 jam".into(),
        ));
    }
    belongs(&s.db, "tasks", b.task_id, pid).await?;
    belongs(&s.db, "members", b.member_id, pid).await?;
    let row = sqlx::query_as::<_, TimeRow>(
        "INSERT INTO time_entries (project_id, task_id, member_id, user_id, work_date, minutes, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *",
    )
    .bind(pid)
    .bind(b.task_id)
    .bind(b.member_id)
    .bind(user.0)
    .bind(b.work_date)
    .bind(minutes)
    .bind(b.note.unwrap_or_default())
    .fetch_one(&s.db)
    .await?;
    Ok(Json(row))
}
delete_handler!(delete_time, "time_entries");

const STOP_SQL: &str = "UPDATE time_entries
     SET minutes = GREATEST(1, CEIL(EXTRACT(EPOCH FROM (now() - timer_started_at)) / 60)::int),
         timer_started_at = NULL
     WHERE user_id = $1 AND timer_started_at IS NOT NULL";

pub async fn start_timer(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<TimeBody>,
) -> AppResult<Json<TimeRow>> {
    project_access(&s.db, pid, user.0).await?;
    belongs(&s.db, "tasks", b.task_id, pid).await?;
    belongs(&s.db, "members", b.member_id, pid).await?;
    let mut tx = s.db.begin().await?;
    // Hanya satu timer yang boleh berjalan pada satu waktu.
    sqlx::query(STOP_SQL).bind(user.0).execute(&mut *tx).await?;
    let row = sqlx::query_as::<_, TimeRow>(
        "INSERT INTO time_entries (project_id, task_id, member_id, user_id, work_date, minutes, note, timer_started_at)
         VALUES ($1, $2, $3, $4, $5, 0, $6, now()) RETURNING *",
    )
    .bind(pid)
    .bind(b.task_id)
    .bind(b.member_id)
    .bind(user.0)
    .bind(b.work_date)
    .bind(b.note.unwrap_or_default())
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(row))
}

pub async fn stop_timer(
    State(s): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Option<TimeRow>>> {
    let sql = format!("{STOP_SQL} RETURNING *");
    let row = sqlx::query_as::<_, TimeRow>(&sql)
        .bind(user.0)
        .fetch_optional(&s.db)
        .await?;
    Ok(Json(row))
}

pub async fn running_timer(
    State(s): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Option<TimeRow>>> {
    let sql = format!("{TIME_SELECT} WHERE te.user_id = $1 AND te.timer_started_at IS NOT NULL");
    let row = sqlx::query_as::<_, TimeRow>(&sql)
        .bind(user.0)
        .fetch_optional(&s.db)
        .await?;
    Ok(Json(row))
}

// ───────────────────────── Agenda / seremoni ─────────────────────────

#[derive(Deserialize)]
pub struct EventBody {
    pub kind: Option<String>,
    pub title: String,
    pub starts_on: NaiveDate,
    pub start_time: Option<String>,
    pub duration_minutes: Option<i32>,
    pub sprint_id: Option<Uuid>,
    pub notes: Option<String>,
}

fn parse_time(t: &Option<String>) -> AppResult<NaiveTime> {
    match t {
        None => Ok(NaiveTime::from_hms_opt(9, 0, 0).unwrap_or_default()),
        Some(v) => NaiveTime::parse_from_str(v, "%H:%M")
            .or_else(|_| NaiveTime::parse_from_str(v, "%H:%M:%S"))
            .map_err(|_| AppError::BadRequest("Format jam harus HH:MM".into())),
    }
}

pub async fn create_event(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<EventBody>,
) -> AppResult<Json<Event>> {
    project_access(&s.db, pid, user.0).await?;
    need(&b.title, "Judul agenda")?;
    belongs(&s.db, "sprints", b.sprint_id, pid).await?;
    let time = parse_time(&b.start_time)?;
    let e = sqlx::query_as::<_, Event>(
        "INSERT INTO events (project_id, sprint_id, kind, title, starts_on, start_time, duration_minutes, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *",
    )
    .bind(pid)
    .bind(b.sprint_id)
    .bind(b.kind.unwrap_or_else(|| "meeting".into()))
    .bind(b.title.trim())
    .bind(b.starts_on)
    .bind(time)
    .bind(b.duration_minutes.unwrap_or(60).clamp(5, 1440))
    .bind(b.notes.unwrap_or_default())
    .fetch_one(&s.db)
    .await?;
    Ok(Json(e))
}

pub async fn update_event(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<EventBody>,
) -> AppResult<Json<Event>> {
    let pid = child_project(&s.db, "events", id, user.0).await?;
    need(&b.title, "Judul agenda")?;
    belongs(&s.db, "sprints", b.sprint_id, pid).await?;
    let time = parse_time(&b.start_time)?;
    let e = sqlx::query_as::<_, Event>(
        "UPDATE events SET kind = COALESCE($2, kind), title = $3, starts_on = $4, start_time = $5,
            duration_minutes = COALESCE($6, duration_minutes), sprint_id = $7, notes = COALESCE($8, notes)
         WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(b.kind)
    .bind(b.title.trim())
    .bind(b.starts_on)
    .bind(time)
    .bind(b.duration_minutes.map(|d| d.clamp(5, 1440)))
    .bind(b.sprint_id)
    .bind(b.notes)
    .fetch_one(&s.db)
    .await?;
    Ok(Json(e))
}
delete_handler!(delete_event, "events");

// ───────────────────────── Retrospektif ─────────────────────────

#[derive(Deserialize)]
pub struct RetroQuery {
    pub sprint_id: Option<Uuid>,
}

pub async fn list_retro(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Query(q): Query<RetroQuery>,
) -> AppResult<Json<Vec<RetroItem>>> {
    project_access(&s.db, pid, user.0).await?;
    let rows = sqlx::query_as::<_, RetroItem>(
        "SELECT * FROM retro_items WHERE project_id = $1 AND ($2::uuid IS NULL OR sprint_id = $2)
         ORDER BY votes DESC, created_at",
    )
    .bind(pid)
    .bind(q.sprint_id)
    .fetch_all(&s.db)
    .await?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
pub struct RetroBody {
    pub sprint_id: Option<Uuid>,
    pub kind: Option<String>,
    pub body: Option<String>,
    pub done: Option<bool>,
}

fn check_kind(kind: &Option<String>) -> AppResult<()> {
    match kind.as_deref() {
        None | Some("went_well") | Some("improve") | Some("action") => Ok(()),
        _ => Err(AppError::BadRequest(
            "Jenis catatan retrospektif tidak valid".into(),
        )),
    }
}

pub async fn create_retro(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<RetroBody>,
) -> AppResult<Json<RetroItem>> {
    project_access(&s.db, pid, user.0).await?;
    check_kind(&b.kind)?;
    let kind = b
        .kind
        .ok_or_else(|| AppError::BadRequest("Jenis catatan wajib diisi".into()))?;
    let sprint_id = b
        .sprint_id
        .ok_or_else(|| AppError::BadRequest("Sprint wajib dipilih".into()))?;
    let body = b.body.unwrap_or_default();
    need(&body, "Isi catatan")?;
    belongs(&s.db, "sprints", Some(sprint_id), pid).await?;
    let r = sqlx::query_as::<_, RetroItem>(
        "INSERT INTO retro_items (project_id, sprint_id, kind, body) VALUES ($1, $2, $3, $4) RETURNING *",
    )
    .bind(pid)
    .bind(sprint_id)
    .bind(kind)
    .bind(body.trim())
    .fetch_one(&s.db)
    .await?;
    Ok(Json(r))
}

pub async fn update_retro(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<RetroBody>,
) -> AppResult<Json<RetroItem>> {
    child_project(&s.db, "retro_items", id, user.0).await?;
    check_kind(&b.kind)?;
    let r = sqlx::query_as::<_, RetroItem>(
        "UPDATE retro_items SET kind = COALESCE($2, kind), body = COALESCE($3, body), done = COALESCE($4, done)
         WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(b.kind)
    .bind(b.body.map(|t| t.trim().to_string()).filter(|t| !t.is_empty()))
    .bind(b.done)
    .fetch_one(&s.db)
    .await?;
    Ok(Json(r))
}

pub async fn vote_retro(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<RetroItem>> {
    child_project(&s.db, "retro_items", id, user.0).await?;
    let r = sqlx::query_as::<_, RetroItem>(
        "UPDATE retro_items SET votes = votes + 1 WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .fetch_one(&s.db)
    .await?;
    Ok(Json(r))
}
delete_handler!(delete_retro, "retro_items");

// ───────────────────────── Aktivitas ─────────────────────────

pub async fn list_activity(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
) -> AppResult<Json<Vec<Activity>>> {
    project_access(&s.db, pid, user.0).await?;
    let rows = sqlx::query_as::<_, Activity>(
        "SELECT a.id, a.project_id, a.text, a.created_at, u.name AS actor
         FROM activity a LEFT JOIN users u ON u.id = a.user_id
         WHERE a.project_id = $1 ORDER BY a.created_at DESC LIMIT 40",
    )
    .bind(pid)
    .fetch_all(&s.db)
    .await?;
    Ok(Json(rows))
}
