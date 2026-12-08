use crate::{
    auth::AuthUser,
    error::{need, AppError, AppResult},
    models::*,
    util::{child_project, delete_handler, log, ok, project_access},
    AppState,
};
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{Datelike, Duration, NaiveDate, NaiveTime, Weekday};
use serde::Deserialize;
use serde_json::Value;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

/// Pastikan record rujukan (fitur, sprint, anggota) memang milik proyek yang sama.
async fn same_project(
    db: &PgPool,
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

// ───────────────────────── Tim ─────────────────────────

#[derive(Deserialize)]
pub struct TeamBody {
    pub name: String,
    pub focus: Option<String>,
    pub color: Option<String>,
}

pub async fn create_team(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<TeamBody>,
) -> AppResult<Json<Team>> {
    project_access(&s.db, pid, user.0).await?;
    need(&b.name, "Nama tim")?;
    let t = sqlx::query_as::<_, Team>(
        "INSERT INTO teams (project_id, name, focus, color, position)
         VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(position), 0) + 1 FROM teams WHERE project_id = $1)) RETURNING *",
    )
    .bind(pid)
    .bind(b.name.trim())
    .bind(b.focus.unwrap_or_default())
    .bind(b.color.unwrap_or_else(|| "#6D3AE0".into()))
    .fetch_one(&s.db)
    .await?;
    Ok(Json(t))
}

pub async fn update_team(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<TeamBody>,
) -> AppResult<Json<Team>> {
    child_project(&s.db, "teams", id, user.0).await?;
    need(&b.name, "Nama tim")?;
    let t = sqlx::query_as::<_, Team>(
        "UPDATE teams SET name = $2, focus = COALESCE($3, focus), color = COALESCE($4, color) WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(b.name.trim())
    .bind(b.focus)
    .bind(b.color)
    .fetch_one(&s.db)
    .await?;
    Ok(Json(t))
}
delete_handler!(delete_team, "teams");

// ───────────────────────── Peran ─────────────────────────

#[derive(Deserialize)]
pub struct RoleBody {
    pub name: String,
    pub kind: Option<String>,
    pub color: Option<String>,
    pub responsibilities: Option<Vec<String>>,
}

pub async fn create_role(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<RoleBody>,
) -> AppResult<Json<Role>> {
    project_access(&s.db, pid, user.0).await?;
    need(&b.name, "Nama peran")?;
    let r = sqlx::query_as::<_, Role>(
        "INSERT INTO roles (project_id, name, kind, color, responsibilities, position)
         VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(MAX(position), 0) + 1 FROM roles WHERE project_id = $1)) RETURNING *",
    )
    .bind(pid)
    .bind(b.name.trim())
    .bind(b.kind.unwrap_or_else(|| "developer".into()))
    .bind(b.color.unwrap_or_else(|| "#4A22D6".into()))
    .bind(b.responsibilities.unwrap_or_default())
    .fetch_one(&s.db)
    .await?;
    Ok(Json(r))
}

pub async fn update_role(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<RoleBody>,
) -> AppResult<Json<Role>> {
    child_project(&s.db, "roles", id, user.0).await?;
    need(&b.name, "Nama peran")?;
    let r = sqlx::query_as::<_, Role>(
        "UPDATE roles SET name = $2, kind = COALESCE($3, kind), color = COALESCE($4, color),
            responsibilities = COALESCE($5, responsibilities) WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(b.name.trim())
    .bind(b.kind)
    .bind(b.color)
    .bind(b.responsibilities)
    .fetch_one(&s.db)
    .await?;
    Ok(Json(r))
}
delete_handler!(delete_role, "roles");

// ───────────────────────── Anggota ─────────────────────────

#[derive(Deserialize)]
pub struct MemberBody {
    pub name: String,
    pub email: Option<String>,
    pub team_id: Option<Uuid>,
    pub role_id: Option<Uuid>,
    pub capacity_hours: Option<i32>,
    pub color: Option<String>,
}

pub async fn create_member(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<MemberBody>,
) -> AppResult<Json<Member>> {
    project_access(&s.db, pid, user.0).await?;
    need(&b.name, "Nama anggota")?;
    same_project(&s.db, "teams", b.team_id, pid).await?;
    same_project(&s.db, "roles", b.role_id, pid).await?;
    let m = sqlx::query_as::<_, Member>(
        "INSERT INTO members (project_id, team_id, role_id, name, email, capacity_hours, color)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, '#6D3AE0')) RETURNING *",
    )
    .bind(pid)
    .bind(b.team_id)
    .bind(b.role_id)
    .bind(b.name.trim())
    .bind(b.email.unwrap_or_default())
    .bind(b.capacity_hours.unwrap_or(30).clamp(1, 80))
    .bind(b.color)
    .fetch_one(&s.db)
    .await?;
    log(
        &s.db,
        pid,
        user.0,
        &format!("menambahkan anggota {}", m.name),
    )
    .await;
    Ok(Json(m))
}

pub async fn update_member(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<MemberBody>,
) -> AppResult<Json<Member>> {
    let pid = child_project(&s.db, "members", id, user.0).await?;
    need(&b.name, "Nama anggota")?;
    same_project(&s.db, "teams", b.team_id, pid).await?;
    same_project(&s.db, "roles", b.role_id, pid).await?;
    let m = sqlx::query_as::<_, Member>(
        "UPDATE members SET name = $2, email = COALESCE($3, email), team_id = $4, role_id = $5,
            capacity_hours = COALESCE($6, capacity_hours), color = COALESCE($7, color) WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(b.name.trim())
    .bind(b.email)
    .bind(b.team_id)
    .bind(b.role_id)
    .bind(b.capacity_hours.map(|v| v.clamp(1, 80)))
    .bind(b.color)
    .fetch_one(&s.db)
    .await?;
    Ok(Json(m))
}
delete_handler!(delete_member, "members");

// ───────────────────────── Fitur & checklist ─────────────────────────

#[derive(Deserialize)]
pub struct FeatureBody {
    pub title: String,
    pub description: Option<String>,
    pub team_id: Option<Uuid>,
    pub priority: Option<String>,
    pub status: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub due_date: Option<NaiveDate>,
    pub points: Option<i32>,
}

fn check_dates(start: Option<NaiveDate>, end: Option<NaiveDate>) -> AppResult<()> {
    if let (Some(a), Some(b)) = (start, end) {
        if b < a {
            return Err(AppError::BadRequest(
                "Tanggal selesai tidak boleh sebelum tanggal mulai".into(),
            ));
        }
    }
    Ok(())
}

pub async fn create_feature(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<FeatureBody>,
) -> AppResult<Json<Feature>> {
    project_access(&s.db, pid, user.0).await?;
    need(&b.title, "Judul fitur")?;
    check_dates(b.start_date, b.due_date)?;
    same_project(&s.db, "teams", b.team_id, pid).await?;
    let f = sqlx::query_as::<_, Feature>(
        "INSERT INTO features (project_id, team_id, title, description, priority, start_date, due_date, points, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, (SELECT COALESCE(MAX(position), 0) + 1 FROM features WHERE project_id = $1))
         RETURNING *",
    )
    .bind(pid)
    .bind(b.team_id)
    .bind(b.title.trim())
    .bind(b.description.unwrap_or_default())
    .bind(b.priority.unwrap_or_else(|| "medium".into()))
    .bind(b.start_date)
    .bind(b.due_date)
    .bind(b.points.unwrap_or(0).max(0))
    .fetch_one(&s.db)
    .await?;
    log(
        &s.db,
        pid,
        user.0,
        &format!("menambahkan fitur “{}”", f.title),
    )
    .await;
    Ok(Json(f))
}

pub async fn update_feature(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<FeatureBody>,
) -> AppResult<Json<Feature>> {
    let pid = child_project(&s.db, "features", id, user.0).await?;
    need(&b.title, "Judul fitur")?;
    check_dates(b.start_date, b.due_date)?;
    same_project(&s.db, "teams", b.team_id, pid).await?;
    let before: String = sqlx::query_scalar("SELECT status FROM features WHERE id = $1")
        .bind(id)
        .fetch_one(&s.db)
        .await?;
    let f = sqlx::query_as::<_, Feature>(
        "UPDATE features SET title = $2, description = COALESCE($3, description), team_id = $4,
            priority = COALESCE($5, priority), status = COALESCE($6::text, status),
            start_date = $7, due_date = $8, points = COALESCE($9, points),
            completed_at = CASE WHEN COALESCE($6::text, status) = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END
         WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(b.title.trim())
    .bind(b.description)
    .bind(b.team_id)
    .bind(b.priority)
    .bind(b.status)
    .bind(b.start_date)
    .bind(b.due_date)
    .bind(b.points.map(|p| p.max(0)))
    .fetch_one(&s.db)
    .await?;
    if f.status == "done" {
        // Fitur ditandai selesai: seluruh checklist ikut tercentang.
        sqlx::query("UPDATE feature_items SET done = true, done_at = COALESCE(done_at, now()) WHERE feature_id = $1")
            .bind(id)
            .execute(&s.db)
            .await?;
        if before != "done" {
            log(
                &s.db,
                pid,
                user.0,
                &format!("menyelesaikan fitur “{}”", f.title),
            )
            .await;
        }
    }
    Ok(Json(f))
}
delete_handler!(delete_feature, "features");

/// Hitung ulang status fitur dari checklist-nya. Mengembalikan (status_lama, status_baru, judul).
async fn recalc_feature(db: &PgPool, feature_id: Uuid) -> AppResult<(String, String, String)> {
    let before: String = sqlx::query_scalar("SELECT status FROM features WHERE id = $1")
        .bind(feature_id)
        .fetch_one(db)
        .await?;
    let (after, title): (String, String) = sqlx::query_as(
        "UPDATE features f SET
            status = CASE
                WHEN (SELECT count(*) FROM feature_items WHERE feature_id = f.id) = 0 THEN f.status
                WHEN (SELECT count(*) FROM feature_items WHERE feature_id = f.id AND NOT done) = 0 THEN 'done'
                WHEN f.status = 'blocked' THEN 'blocked'
                WHEN (SELECT count(*) FROM feature_items WHERE feature_id = f.id AND done) > 0 THEN 'in_progress'
                ELSE 'todo' END,
            completed_at = CASE
                WHEN (SELECT count(*) FROM feature_items WHERE feature_id = f.id) > 0
                 AND (SELECT count(*) FROM feature_items WHERE feature_id = f.id AND NOT done) = 0
                THEN COALESCE(f.completed_at, now()) ELSE NULL END
         WHERE f.id = $1 RETURNING f.status, f.title",
    )
    .bind(feature_id)
    .fetch_one(db)
    .await?;
    Ok((before, after, title))
}

#[derive(Deserialize)]
pub struct ItemBody {
    pub title: Option<String>,
    pub done: Option<bool>,
}

pub async fn create_item(
    State(s): State<AppState>,
    user: AuthUser,
    Path(fid): Path<Uuid>,
    Json(b): Json<ItemBody>,
) -> AppResult<Json<FeatureItem>> {
    let pid = child_project(&s.db, "features", fid, user.0).await?;
    let title = b.title.unwrap_or_default();
    need(&title, "Judul checklist")?;
    let it = sqlx::query_as::<_, FeatureItem>(
        "INSERT INTO feature_items (feature_id, project_id, title, position)
         VALUES ($1, $2, $3, (SELECT COALESCE(MAX(position), 0) + 1 FROM feature_items WHERE feature_id = $1)) RETURNING *",
    )
    .bind(fid)
    .bind(pid)
    .bind(title.trim())
    .fetch_one(&s.db)
    .await?;
    recalc_feature(&s.db, fid).await?;
    Ok(Json(it))
}

pub async fn update_item(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<ItemBody>,
) -> AppResult<Json<FeatureItem>> {
    let pid = child_project(&s.db, "feature_items", id, user.0).await?;
    let it = sqlx::query_as::<_, FeatureItem>(
        "UPDATE feature_items SET title = COALESCE($2, title), done = COALESCE($3, done),
            done_at = CASE WHEN COALESCE($3, done) THEN COALESCE(done_at, now()) ELSE NULL END
         WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(
        b.title
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty()),
    )
    .bind(b.done)
    .fetch_one(&s.db)
    .await?;
    let (before, after, title) = recalc_feature(&s.db, it.feature_id).await?;
    if before != "done" && after == "done" {
        log(
            &s.db,
            pid,
            user.0,
            &format!("menyelesaikan fitur “{title}”"),
        )
        .await;
    }
    Ok(Json(it))
}

pub async fn delete_item(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Value>> {
    child_project(&s.db, "feature_items", id, user.0).await?;
    let fid: Uuid =
        sqlx::query_scalar("DELETE FROM feature_items WHERE id = $1 RETURNING feature_id")
            .bind(id)
            .fetch_one(&s.db)
            .await?;
    recalc_feature(&s.db, fid).await?;
    Ok(ok())
}

// ───────────────────────── Sprint ─────────────────────────

#[derive(Deserialize)]
pub struct SprintBody {
    pub name: Option<String>,
    pub goal: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
}

fn workday_forward(mut d: NaiveDate) -> NaiveDate {
    while matches!(d.weekday(), Weekday::Sat | Weekday::Sun) {
        d += Duration::days(1);
    }
    d
}

fn workday_back(mut d: NaiveDate) -> NaiveDate {
    while matches!(d.weekday(), Weekday::Sat | Weekday::Sun) {
        d -= Duration::days(1);
    }
    d
}

fn ceremony(
    settings: &Value,
    key: &str,
    def_time: &str,
    def_minutes: i32,
) -> Option<(NaiveTime, i32)> {
    let c = settings.get("ceremonies").and_then(|c| c.get(key));
    let on = c
        .and_then(|c| c.get("on"))
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    if !on {
        return None;
    }
    let time = c
        .and_then(|c| c.get("time"))
        .and_then(|v| v.as_str())
        .and_then(|t| NaiveTime::parse_from_str(t, "%H:%M").ok())
        .or_else(|| NaiveTime::parse_from_str(def_time, "%H:%M").ok())
        .unwrap_or_default();
    let minutes = c
        .and_then(|c| c.get("duration"))
        .and_then(|v| v.as_i64())
        .map(|d| d as i32)
        .unwrap_or(def_minutes);
    Some((time, minutes))
}

/// Buat jadwal planning (hari pertama) serta review dan retrospektif (hari terakhir) sebuah sprint.
pub async fn seed_ceremonies(
    conn: &mut PgConnection,
    project_id: Uuid,
    sprint: &Sprint,
    settings: &Value,
) -> AppResult<()> {
    if settings.get("auto_ceremonies").and_then(|v| v.as_bool()) == Some(false) {
        return Ok(());
    }
    let plan = ceremony(settings, "planning", "09:00", 120).map(|(t, m)| {
        (
            "planning",
            format!("Sprint Planning · {}", sprint.name),
            workday_forward(sprint.start_date),
            t,
            m,
        )
    });
    let review = ceremony(settings, "review", "14:00", 60).map(|(t, m)| {
        (
            "review",
            format!("Sprint Review · {}", sprint.name),
            workday_back(sprint.end_date),
            t,
            m,
        )
    });
    let retro = ceremony(settings, "retro", "15:30", 60).map(|(t, m)| {
        (
            "retro",
            format!("Retrospektif · {}", sprint.name),
            workday_back(sprint.end_date),
            t,
            m,
        )
    });
    for (kind, title, date, time, minutes) in [plan, review, retro].into_iter().flatten() {
        sqlx::query(
            "INSERT INTO events (project_id, sprint_id, kind, title, starts_on, start_time, duration_minutes)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(project_id)
        .bind(sprint.id)
        .bind(kind)
        .bind(title)
        .bind(date)
        .bind(time)
        .bind(minutes)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

pub async fn create_sprint(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<SprintBody>,
) -> AppResult<Json<Sprint>> {
    let project = project_access(&s.db, pid, user.0).await?;
    let last_end: Option<NaiveDate> =
        sqlx::query_scalar("SELECT MAX(end_date) FROM sprints WHERE project_id = $1")
            .bind(pid)
            .fetch_one(&s.db)
            .await?;
    let start = b
        .start_date
        .or_else(|| last_end.map(|d| d + Duration::days(1)))
        .unwrap_or_else(|| chrono::Utc::now().date_naive());
    let end = b
        .end_date
        .unwrap_or_else(|| start + Duration::days((project.sprint_length_days - 1) as i64));
    check_dates(Some(start), Some(end))?;

    let mut tx = s.db.begin().await?;
    let number: i32 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(number), 0) + 1 FROM sprints WHERE project_id = $1",
    )
    .bind(pid)
    .fetch_one(&mut *tx)
    .await?;
    let name = b
        .name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| format!("Sprint {number}"));
    let sprint = sqlx::query_as::<_, Sprint>(
        "INSERT INTO sprints (project_id, number, name, goal, start_date, end_date) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
    )
    .bind(pid)
    .bind(number)
    .bind(name.trim())
    .bind(b.goal.unwrap_or_default())
    .bind(start)
    .bind(end)
    .fetch_one(&mut *tx)
    .await?;
    seed_ceremonies(&mut tx, pid, &sprint, &project.settings).await?;
    tx.commit().await?;
    Ok(Json(sprint))
}

pub async fn update_sprint(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<SprintBody>,
) -> AppResult<Json<Sprint>> {
    child_project(&s.db, "sprints", id, user.0).await?;
    check_dates(b.start_date, b.end_date)?;
    let sp = sqlx::query_as::<_, Sprint>(
        "UPDATE sprints SET name = COALESCE($2, name), goal = COALESCE($3, goal),
            start_date = COALESCE($4, start_date), end_date = COALESCE($5, end_date) WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(b.name.filter(|n| !n.trim().is_empty()))
    .bind(b.goal)
    .bind(b.start_date)
    .bind(b.end_date)
    .fetch_one(&s.db)
    .await?;
    Ok(Json(sp))
}
delete_handler!(delete_sprint, "sprints");

pub async fn start_sprint(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Sprint>> {
    let pid = child_project(&s.db, "sprints", id, user.0).await?;
    let current = sqlx::query_as::<_, Sprint>("SELECT * FROM sprints WHERE id = $1")
        .bind(id)
        .fetch_one(&s.db)
        .await?;
    if current.status != "planned" {
        return Err(AppError::BadRequest(
            "Hanya sprint berstatus “direncanakan” yang bisa dimulai".into(),
        ));
    }
    let active: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM sprints WHERE project_id = $1 AND status = 'active'")
            .bind(pid)
            .fetch_optional(&s.db)
            .await?;
    if active.is_some() {
        return Err(AppError::Conflict(
            "Masih ada sprint aktif. Selesaikan dulu sebelum memulai sprint baru.".into(),
        ));
    }
    let mut tx = s.db.begin().await?;
    sqlx::query("UPDATE tasks SET status = 'todo' WHERE sprint_id = $1 AND status = 'backlog'")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let committed: i32 =
        sqlx::query_scalar("SELECT COALESCE(SUM(points), 0)::int FROM tasks WHERE sprint_id = $1")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    let sp = sqlx::query_as::<_, Sprint>(
        "UPDATE sprints SET status = 'active', committed_points = $2 WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(committed)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    log(&s.db, pid, user.0, &format!("memulai {}", sp.name)).await;
    Ok(Json(sp))
}

#[derive(Deserialize)]
pub struct CompleteBody {
    pub move_to: Option<Uuid>,
}

pub async fn complete_sprint(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<CompleteBody>,
) -> AppResult<Json<Sprint>> {
    let pid = child_project(&s.db, "sprints", id, user.0).await?;
    let current = sqlx::query_as::<_, Sprint>("SELECT * FROM sprints WHERE id = $1")
        .bind(id)
        .fetch_one(&s.db)
        .await?;
    if current.status != "active" {
        return Err(AppError::BadRequest(
            "Hanya sprint aktif yang bisa diselesaikan".into(),
        ));
    }
    if let Some(next) = b.move_to {
        let ok_next: Option<i32> = sqlx::query_scalar(
            "SELECT 1 FROM sprints WHERE id = $1 AND project_id = $2 AND status = 'planned'",
        )
        .bind(next)
        .bind(pid)
        .fetch_optional(&s.db)
        .await?;
        if ok_next.is_none() {
            return Err(AppError::BadRequest(
                "Sprint tujuan harus berstatus direncanakan".into(),
            ));
        }
    }
    let mut tx = s.db.begin().await?;
    let completed: i32 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(points), 0)::int FROM tasks WHERE sprint_id = $1 AND status = 'done'",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    // Pekerjaan yang belum selesai kembali ke tahap perencanaan (backlog atau sprint berikutnya).
    sqlx::query(
        "UPDATE tasks SET sprint_id = $2, status = 'backlog', started_at = NULL WHERE sprint_id = $1 AND status <> 'done'",
    )
    .bind(id)
    .bind(b.move_to)
    .execute(&mut *tx)
    .await?;
    let sp = sqlx::query_as::<_, Sprint>(
        "UPDATE sprints SET status = 'completed', completed_points = $2 WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(completed)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    log(
        &s.db,
        pid,
        user.0,
        &format!(
            "menyelesaikan {} ({} dari {} poin)",
            sp.name, sp.completed_points, sp.committed_points
        ),
    )
    .await;
    Ok(Json(sp))
}

// ───────────────────────── Tugas ─────────────────────────

#[derive(Deserialize)]
pub struct TaskBody {
    pub title: String,
    pub description: Option<String>,
    pub feature_id: Option<Uuid>,
    pub sprint_id: Option<Uuid>,
    pub assignee_id: Option<Uuid>,
    pub status: Option<String>,
    pub priority: Option<String>,
    pub points: Option<i32>,
    pub estimate_minutes: Option<i32>,
    pub due_date: Option<NaiveDate>,
    pub blocked: Option<bool>,
    pub blocked_reason: Option<String>,
}

fn check_status(status: &Option<String>) -> AppResult<()> {
    if let Some(st) = status {
        if st.trim().is_empty() || st.len() > 40 {
            return Err(AppError::BadRequest("Status tidak valid".into()));
        }
    }
    Ok(())
}

pub async fn create_task(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<TaskBody>,
) -> AppResult<Json<Task>> {
    project_access(&s.db, pid, user.0).await?;
    need(&b.title, "Judul tugas")?;
    check_status(&b.status)?;
    same_project(&s.db, "features", b.feature_id, pid).await?;
    same_project(&s.db, "sprints", b.sprint_id, pid).await?;
    same_project(&s.db, "members", b.assignee_id, pid).await?;
    let status = b.status.unwrap_or_else(|| "backlog".into());
    let t = sqlx::query_as::<_, Task>(
        "INSERT INTO tasks (project_id, feature_id, sprint_id, assignee_id, title, description, status, priority,
                points, estimate_minutes, due_date, blocked, blocked_reason, position, started_at, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                (SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE project_id = $1),
                CASE WHEN $7 IN ('backlog', 'todo') THEN NULL ELSE now() END,
                CASE WHEN $7 = 'done' THEN now() ELSE NULL END)
         RETURNING *",
    )
    .bind(pid)
    .bind(b.feature_id)
    .bind(b.sprint_id)
    .bind(b.assignee_id)
    .bind(b.title.trim())
    .bind(b.description.unwrap_or_default())
    .bind(&status)
    .bind(b.priority.unwrap_or_else(|| "medium".into()))
    .bind(b.points.unwrap_or(0).max(0))
    .bind(b.estimate_minutes.unwrap_or(0).max(0))
    .bind(b.due_date)
    .bind(b.blocked.unwrap_or(false))
    .bind(b.blocked_reason.unwrap_or_default())
    .fetch_one(&s.db)
    .await?;
    Ok(Json(t))
}

pub async fn update_task(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<TaskBody>,
) -> AppResult<Json<Task>> {
    let pid = child_project(&s.db, "tasks", id, user.0).await?;
    need(&b.title, "Judul tugas")?;
    check_status(&b.status)?;
    same_project(&s.db, "features", b.feature_id, pid).await?;
    same_project(&s.db, "sprints", b.sprint_id, pid).await?;
    same_project(&s.db, "members", b.assignee_id, pid).await?;
    let before: String = sqlx::query_scalar("SELECT status FROM tasks WHERE id = $1")
        .bind(id)
        .fetch_one(&s.db)
        .await?;
    let t = sqlx::query_as::<_, Task>(
        "UPDATE tasks SET title = $2, description = COALESCE($3, description), feature_id = $4, sprint_id = $5,
            assignee_id = $6, status = COALESCE($7::text, status), priority = COALESCE($8, priority),
            points = COALESCE($9, points), estimate_minutes = COALESCE($10, estimate_minutes), due_date = $11,
            blocked = COALESCE($12, blocked), blocked_reason = COALESCE($13, blocked_reason),
            completed_at = CASE WHEN COALESCE($7::text, status) = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END,
            started_at = CASE WHEN COALESCE($7::text, status) IN ('backlog', 'todo') THEN NULL ELSE COALESCE(started_at, now()) END
         WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(b.title.trim())
    .bind(b.description)
    .bind(b.feature_id)
    .bind(b.sprint_id)
    .bind(b.assignee_id)
    .bind(b.status)
    .bind(b.priority)
    .bind(b.points.map(|p| p.max(0)))
    .bind(b.estimate_minutes.map(|p| p.max(0)))
    .bind(b.due_date)
    .bind(b.blocked)
    .bind(b.blocked_reason)
    .fetch_one(&s.db)
    .await?;
    if t.status == "done" && before != "done" {
        log(
            &s.db,
            pid,
            user.0,
            &format!("menyelesaikan tugas “{}”", t.title),
        )
        .await;
    }
    Ok(Json(t))
}

#[derive(Deserialize)]
pub struct MoveBody {
    pub status: String,
    pub position: Option<f64>,
}

pub async fn move_task(
    State(s): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(b): Json<MoveBody>,
) -> AppResult<Json<Task>> {
    let pid = child_project(&s.db, "tasks", id, user.0).await?;
    check_status(&Some(b.status.clone()))?;
    let before: String = sqlx::query_scalar("SELECT status FROM tasks WHERE id = $1")
        .bind(id)
        .fetch_one(&s.db)
        .await?;
    let t = sqlx::query_as::<_, Task>(
        "UPDATE tasks SET status = $2, position = COALESCE($3, position),
            completed_at = CASE WHEN $2 = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END,
            started_at = CASE WHEN $2 IN ('backlog', 'todo') THEN NULL ELSE COALESCE(started_at, now()) END
         WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(&b.status)
    .bind(b.position)
    .fetch_one(&s.db)
    .await?;
    if t.status == "done" && before != "done" {
        log(
            &s.db,
            pid,
            user.0,
            &format!("menyelesaikan tugas “{}”", t.title),
        )
        .await;
    }
    Ok(Json(t))
}
delete_handler!(delete_task, "tasks");
