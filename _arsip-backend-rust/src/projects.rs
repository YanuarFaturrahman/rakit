use crate::{
    auth::AuthUser,
    error::{need, AppError, AppResult},
    models::*,
    planning::seed_ceremonies,
    util::{log, ok, project_access},
    AppState,
};
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Deserialize)]
pub struct NewTeam {
    pub name: String,
    pub focus: Option<String>,
    pub color: Option<String>,
}

#[derive(Deserialize)]
pub struct NewRole {
    pub name: String,
    pub kind: Option<String>,
    pub color: Option<String>,
    #[serde(default)]
    pub responsibilities: Vec<String>,
}

#[derive(Deserialize)]
pub struct NewMember {
    pub name: String,
    pub email: Option<String>,
    pub team_index: Option<usize>,
    pub role_index: Option<usize>,
    pub capacity_hours: Option<i32>,
}

#[derive(Deserialize)]
pub struct NewFeature {
    pub title: String,
    pub description: Option<String>,
    pub priority: Option<String>,
    pub team_index: Option<usize>,
    pub points: Option<i32>,
    #[serde(default)]
    pub items: Vec<String>,
}

#[derive(Deserialize)]
pub struct NewProject {
    pub name: String,
    pub key: Option<String>,
    pub description: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub target_date: Option<NaiveDate>,
    pub methodology: Option<String>,
    pub sprint_length_days: Option<i32>,
    pub focus_factor: Option<f64>,
    pub settings: Option<Value>,
    #[serde(default)]
    pub teams: Vec<NewTeam>,
    #[serde(default)]
    pub roles: Vec<NewRole>,
    #[serde(default)]
    pub members: Vec<NewMember>,
    #[serde(default)]
    pub features: Vec<NewFeature>,
}

pub async fn list(
    State(s): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<ProjectSummary>>> {
    let rows = sqlx::query_as::<_, ProjectSummary>(
        "SELECT p.*,
            (SELECT count(*) FROM members m WHERE m.project_id = p.id) AS member_count,
            (SELECT count(*) FROM features f WHERE f.project_id = p.id) AS feature_total,
            (SELECT count(*) FROM features f WHERE f.project_id = p.id AND f.status = 'done') AS feature_done,
            (SELECT count(*) FROM tasks t WHERE t.project_id = p.id) AS task_total,
            (SELECT count(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done') AS task_done,
            (p.owner_id = $1) AS is_owner
         FROM projects p
         WHERE p.owner_id = $1
            OR EXISTS (SELECT 1 FROM project_collaborators c WHERE c.project_id = p.id AND c.user_id = $1)
         ORDER BY p.created_at DESC",
    )
    .bind(user.0)
    .fetch_all(&s.db)
    .await?;
    Ok(Json(rows))
}

pub async fn create(
    State(s): State<AppState>,
    user: AuthUser,
    Json(b): Json<NewProject>,
) -> AppResult<Json<Project>> {
    need(&b.name, "Nama proyek")?;
    let length = b.sprint_length_days.unwrap_or(14).clamp(3, 42);
    let settings = b.settings.clone().unwrap_or_else(|| json!({}));
    let key = b
        .key
        .clone()
        .unwrap_or_default()
        .trim()
        .to_uppercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(6)
        .collect::<String>();

    let mut tx = s.db.begin().await?;

    let project = sqlx::query_as::<_, Project>(
        "INSERT INTO projects (owner_id, name, key, description, start_date, target_date, methodology, sprint_length_days, focus_factor, settings)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *",
    )
    .bind(user.0)
    .bind(b.name.trim())
    .bind(&key)
    .bind(b.description.clone().unwrap_or_default())
    .bind(b.start_date)
    .bind(b.target_date)
    .bind(b.methodology.clone().unwrap_or_else(|| "hybrid".into()))
    .bind(length)
    .bind(b.focus_factor.unwrap_or(0.7).clamp(0.2, 1.0))
    .bind(&settings)
    .fetch_one(&mut *tx)
    .await?;

    let mut team_ids: Vec<Uuid> = Vec::new();
    for (i, t) in b.teams.iter().enumerate() {
        need(&t.name, "Nama tim")?;
        let id: Uuid = sqlx::query_scalar(
            "INSERT INTO teams (project_id, name, focus, color, position) VALUES ($1, $2, $3, $4, $5) RETURNING id",
        )
        .bind(project.id)
        .bind(t.name.trim())
        .bind(t.focus.clone().unwrap_or_default())
        .bind(t.color.clone().unwrap_or_else(|| "#6D3AE0".into()))
        .bind(i as i32)
        .fetch_one(&mut *tx)
        .await?;
        team_ids.push(id);
    }

    let mut role_ids: Vec<Uuid> = Vec::new();
    for (i, r) in b.roles.iter().enumerate() {
        need(&r.name, "Nama peran")?;
        let id: Uuid = sqlx::query_scalar(
            "INSERT INTO roles (project_id, name, kind, color, responsibilities, position) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        )
        .bind(project.id)
        .bind(r.name.trim())
        .bind(r.kind.clone().unwrap_or_else(|| "developer".into()))
        .bind(r.color.clone().unwrap_or_else(|| "#4A22D6".into()))
        .bind(&r.responsibilities)
        .bind(i as i32)
        .fetch_one(&mut *tx)
        .await?;
        role_ids.push(id);
    }

    let palette = [
        "#6D3AE0", "#1FBF8F", "#3B6CF6", "#F5A524", "#F0568B", "#0EA5C6", "#8B5CF6", "#EF6C4D",
    ];
    for (i, m) in b.members.iter().enumerate() {
        need(&m.name, "Nama anggota")?;
        let team_id = m.team_index.and_then(|ix| team_ids.get(ix).copied());
        let role_id = m.role_index.and_then(|ix| role_ids.get(ix).copied());
        sqlx::query(
            "INSERT INTO members (project_id, team_id, role_id, name, email, capacity_hours, color) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(project.id)
        .bind(team_id)
        .bind(role_id)
        .bind(m.name.trim())
        .bind(m.email.clone().unwrap_or_default())
        .bind(m.capacity_hours.unwrap_or(30).clamp(1, 80))
        .bind(palette[i % palette.len()])
        .execute(&mut *tx)
        .await?;
    }

    for (i, f) in b.features.iter().enumerate() {
        need(&f.title, "Judul fitur")?;
        let team_id = f.team_index.and_then(|ix| team_ids.get(ix).copied());
        let fid: Uuid = sqlx::query_scalar(
            "INSERT INTO features (project_id, team_id, title, description, priority, points, position) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
        )
        .bind(project.id)
        .bind(team_id)
        .bind(f.title.trim())
        .bind(f.description.clone().unwrap_or_default())
        .bind(f.priority.clone().unwrap_or_else(|| "medium".into()))
        .bind(f.points.unwrap_or(0))
        .bind(i as i32)
        .fetch_one(&mut *tx)
        .await?;
        for (j, it) in f.items.iter().enumerate() {
            sqlx::query("INSERT INTO feature_items (feature_id, project_id, title, position) VALUES ($1, $2, $3, $4)")
                .bind(fid)
                .bind(project.id)
                .bind(it)
                .bind(j as i32)
                .execute(&mut *tx)
                .await?;
        }
    }

    // Sprint pertama langsung disiapkan beserta jadwal seremoninya.
    let start = b
        .start_date
        .unwrap_or_else(|| chrono::Utc::now().date_naive());
    let end = start + Duration::days((length - 1) as i64);
    let sprint = sqlx::query_as::<_, Sprint>(
        "INSERT INTO sprints (project_id, number, name, start_date, end_date) VALUES ($1, 1, 'Sprint 1', $2, $3) RETURNING *",
    )
    .bind(project.id)
    .bind(start)
    .bind(end)
    .fetch_one(&mut *tx)
    .await?;
    seed_ceremonies(&mut tx, project.id, &sprint, &settings).await?;

    tx.commit().await?;
    log(&s.db, project.id, user.0, "membuat proyek").await;
    Ok(Json(project))
}

#[derive(Serialize)]
pub struct Bundle {
    project: Project,
    teams: Vec<Team>,
    roles: Vec<Role>,
    members: Vec<Member>,
    features: Vec<Feature>,
    items: Vec<FeatureItem>,
    sprints: Vec<Sprint>,
    tasks: Vec<Task>,
    events: Vec<Event>,
    /// "owner" atau "member" (diundang); menentukan apa yang boleh dilakukan di antarmuka.
    my_role: &'static str,
}

/// Seluruh data proyek dalam satu panggilan; frontend menghitung turunannya.
pub async fn bundle(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
) -> AppResult<Json<Bundle>> {
    let project = project_access(&s.db, pid, user.0).await?;
    let my_role = if project.owner_id == user.0 {
        "owner"
    } else {
        "member"
    };
    let db = &s.db;
    let teams = sqlx::query_as::<_, Team>(
        "SELECT * FROM teams WHERE project_id = $1 ORDER BY position, name",
    )
    .bind(pid)
    .fetch_all(db)
    .await?;
    let roles = sqlx::query_as::<_, Role>(
        "SELECT * FROM roles WHERE project_id = $1 ORDER BY position, name",
    )
    .bind(pid)
    .fetch_all(db)
    .await?;
    let members =
        sqlx::query_as::<_, Member>("SELECT * FROM members WHERE project_id = $1 ORDER BY name")
            .bind(pid)
            .fetch_all(db)
            .await?;
    let features = sqlx::query_as::<_, Feature>(
        "SELECT * FROM features WHERE project_id = $1 ORDER BY position, created_at",
    )
    .bind(pid)
    .fetch_all(db)
    .await?;
    let items = sqlx::query_as::<_, FeatureItem>(
        "SELECT * FROM feature_items WHERE project_id = $1 ORDER BY position, title",
    )
    .bind(pid)
    .fetch_all(db)
    .await?;
    let sprints =
        sqlx::query_as::<_, Sprint>("SELECT * FROM sprints WHERE project_id = $1 ORDER BY number")
            .bind(pid)
            .fetch_all(db)
            .await?;
    let tasks = sqlx::query_as::<_, Task>(
        "SELECT * FROM tasks WHERE project_id = $1 ORDER BY position, created_at",
    )
    .bind(pid)
    .fetch_all(db)
    .await?;
    let events = sqlx::query_as::<_, Event>(
        "SELECT * FROM events WHERE project_id = $1 ORDER BY starts_on, start_time",
    )
    .bind(pid)
    .fetch_all(db)
    .await?;
    Ok(Json(Bundle {
        project,
        teams,
        roles,
        members,
        features,
        items,
        sprints,
        tasks,
        events,
        my_role,
    }))
}

#[derive(Deserialize)]
pub struct ProjectBody {
    pub name: String,
    pub key: Option<String>,
    pub description: Option<String>,
    pub status: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub target_date: Option<NaiveDate>,
    pub methodology: Option<String>,
    pub sprint_length_days: Option<i32>,
    pub focus_factor: Option<f64>,
    pub settings: Option<Value>,
}

pub async fn update(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
    Json(b): Json<ProjectBody>,
) -> AppResult<Json<Project>> {
    need(&b.name, "Nama proyek")?;
    let p = sqlx::query_as::<_, Project>(
        "UPDATE projects SET name = $3, key = COALESCE($4, key), description = COALESCE($5, description),
            status = COALESCE($6, status), start_date = $7, target_date = $8,
            methodology = COALESCE($9, methodology), sprint_length_days = COALESCE($10, sprint_length_days),
            focus_factor = COALESCE($11, focus_factor), settings = COALESCE($12, settings)
         WHERE id = $1 AND owner_id = $2 RETURNING *",
    )
    .bind(pid)
    .bind(user.0)
    .bind(b.name.trim())
    .bind(b.key.map(|k| k.trim().to_uppercase()))
    .bind(b.description)
    .bind(b.status)
    .bind(b.start_date)
    .bind(b.target_date)
    .bind(b.methodology)
    .bind(b.sprint_length_days.map(|v| v.clamp(3, 42)))
    .bind(b.focus_factor.map(|v| v.clamp(0.2, 1.0)))
    .bind(b.settings)
    .fetch_optional(&s.db)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(p))
}

pub async fn delete(
    State(s): State<AppState>,
    user: AuthUser,
    Path(pid): Path<Uuid>,
) -> AppResult<Json<Value>> {
    let res = sqlx::query("DELETE FROM projects WHERE id = $1 AND owner_id = $2")
        .bind(pid)
        .bind(user.0)
        .execute(&s.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(ok())
}
