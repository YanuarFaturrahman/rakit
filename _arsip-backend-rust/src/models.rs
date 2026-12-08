use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Debug, Serialize, FromRow)]
pub struct User {
    pub id: Uuid,
    pub email: String,
    pub name: String,
    #[serde(skip_serializing)]
    pub password_hash: String,
    pub created_at: DateTime<Utc>,
    pub email_verified_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Project {
    pub id: Uuid,
    pub owner_id: Uuid,
    pub name: String,
    pub key: String,
    pub description: String,
    pub status: String,
    pub start_date: Option<NaiveDate>,
    pub target_date: Option<NaiveDate>,
    pub methodology: String,
    pub sprint_length_days: i32,
    pub focus_factor: f64,
    pub settings: serde_json::Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct ProjectSummary {
    #[sqlx(flatten)]
    #[serde(flatten)]
    pub project: Project,
    pub member_count: i64,
    pub feature_total: i64,
    pub feature_done: i64,
    pub task_total: i64,
    pub task_done: i64,
    /// false bila proyek ini dibagikan oleh orang lain kepada pengguna.
    pub is_owner: bool,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Team {
    pub id: Uuid,
    pub project_id: Uuid,
    pub name: String,
    pub focus: String,
    pub color: String,
    pub position: i32,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Role {
    pub id: Uuid,
    pub project_id: Uuid,
    pub name: String,
    pub kind: String,
    pub color: String,
    pub responsibilities: Vec<String>,
    pub position: i32,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Member {
    pub id: Uuid,
    pub project_id: Uuid,
    pub team_id: Option<Uuid>,
    pub role_id: Option<Uuid>,
    pub name: String,
    pub email: String,
    pub capacity_hours: i32,
    pub color: String,
    /// Akun yang terhubung ke anggota ini (terisi setelah undangan diterima).
    pub user_id: Option<Uuid>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Feature {
    pub id: Uuid,
    pub project_id: Uuid,
    pub team_id: Option<Uuid>,
    pub title: String,
    pub description: String,
    pub priority: String,
    pub status: String,
    pub start_date: Option<NaiveDate>,
    pub due_date: Option<NaiveDate>,
    pub points: i32,
    pub position: i32,
    pub completed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct FeatureItem {
    pub id: Uuid,
    pub feature_id: Uuid,
    pub project_id: Uuid,
    pub title: String,
    pub done: bool,
    pub position: i32,
    pub done_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Sprint {
    pub id: Uuid,
    pub project_id: Uuid,
    pub number: i32,
    pub name: String,
    pub goal: String,
    pub start_date: NaiveDate,
    pub end_date: NaiveDate,
    pub status: String,
    pub committed_points: i32,
    pub completed_points: i32,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Task {
    pub id: Uuid,
    pub project_id: Uuid,
    pub feature_id: Option<Uuid>,
    pub sprint_id: Option<Uuid>,
    pub assignee_id: Option<Uuid>,
    pub title: String,
    pub description: String,
    pub status: String,
    pub priority: String,
    pub points: i32,
    pub estimate_minutes: i32,
    pub due_date: Option<NaiveDate>,
    pub blocked: bool,
    pub blocked_reason: String,
    pub position: f64,
    pub created_at: DateTime<Utc>,
    pub started_at: Option<DateTime<Utc>>,
    pub completed_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct TimeRow {
    pub id: Uuid,
    pub project_id: Uuid,
    pub task_id: Option<Uuid>,
    pub member_id: Option<Uuid>,
    pub user_id: Uuid,
    pub work_date: NaiveDate,
    pub minutes: i32,
    pub note: String,
    pub timer_started_at: Option<DateTime<Utc>>,
    #[sqlx(default)]
    pub task_title: Option<String>,
    #[sqlx(default)]
    pub project_name: Option<String>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Event {
    pub id: Uuid,
    pub project_id: Uuid,
    pub sprint_id: Option<Uuid>,
    pub kind: String,
    pub title: String,
    pub starts_on: NaiveDate,
    pub start_time: NaiveTime,
    pub duration_minutes: i32,
    pub notes: String,
}

#[derive(Debug, Serialize, FromRow)]
pub struct RetroItem {
    pub id: Uuid,
    pub project_id: Uuid,
    pub sprint_id: Uuid,
    pub kind: String,
    pub body: String,
    pub votes: i32,
    pub done: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct Activity {
    pub id: Uuid,
    pub project_id: Uuid,
    pub text: String,
    pub created_at: DateTime<Utc>,
    pub actor: Option<String>,
}
