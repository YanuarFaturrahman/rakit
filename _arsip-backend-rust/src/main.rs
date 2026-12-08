mod auth;
mod error;
mod invitations;
mod mail;
mod models;
mod planning;
mod projects;
mod tracking;
mod util;

use axum::{
    routing::{delete, get, post, put},
    Router,
};
use sqlx::postgres::PgPoolOptions;
use std::{net::SocketAddr, sync::Arc};
use tower_http::{
    cors::CorsLayer,
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};
use tracing_subscriber::EnvFilter;

#[derive(Clone)]
pub struct AppState {
    pub db: sqlx::PgPool,
    pub jwt_secret: Arc<String>,
    pub mailer: mail::Mailer,
}

fn api_routes() -> Router<AppState> {
    Router::new()
        .route("/health", get(|| async { "ok" }))
        // autentikasi
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/verify-email", post(auth::verify_email))
        .route("/auth/resend-verification", post(auth::resend_verification))
        .route("/auth/me", get(auth::me))
        // proyek
        .route("/projects", get(projects::list).post(projects::create))
        .route(
            "/projects/:id",
            put(projects::update).delete(projects::delete),
        )
        .route("/projects/:id/bundle", get(projects::bundle))
        // akses dan undangan anggota
        .route("/projects/:id/access", get(invitations::access))
        .route("/projects/:id/invitations", post(invitations::invite))
        .route(
            "/projects/:id/collaborators/:user_id",
            delete(invitations::remove_collaborator),
        )
        .route("/invites/preview", post(invitations::preview))
        .route("/invites/accept", post(invitations::accept))
        .route("/invitations/:id", delete(invitations::revoke))
        .route("/invitations/:id/resend", post(invitations::resend))
        // tim, peran, anggota
        .route("/projects/:id/teams", post(planning::create_team))
        .route(
            "/teams/:id",
            put(planning::update_team).delete(planning::delete_team),
        )
        .route("/projects/:id/roles", post(planning::create_role))
        .route(
            "/roles/:id",
            put(planning::update_role).delete(planning::delete_role),
        )
        .route("/projects/:id/members", post(planning::create_member))
        .route(
            "/members/:id",
            put(planning::update_member).delete(planning::delete_member),
        )
        // fitur dan checklist
        .route("/projects/:id/features", post(planning::create_feature))
        .route(
            "/features/:id",
            put(planning::update_feature).delete(planning::delete_feature),
        )
        .route("/features/:id/items", post(planning::create_item))
        .route(
            "/items/:id",
            put(planning::update_item).delete(planning::delete_item),
        )
        // sprint
        .route("/projects/:id/sprints", post(planning::create_sprint))
        .route(
            "/sprints/:id",
            put(planning::update_sprint).delete(planning::delete_sprint),
        )
        .route("/sprints/:id/start", post(planning::start_sprint))
        .route("/sprints/:id/complete", post(planning::complete_sprint))
        // tugas
        .route("/projects/:id/tasks", post(planning::create_task))
        .route(
            "/tasks/:id",
            put(planning::update_task).delete(planning::delete_task),
        )
        .route("/tasks/:id/move", post(planning::move_task))
        // waktu
        .route(
            "/projects/:id/time",
            get(tracking::list_time).post(tracking::log_time),
        )
        .route("/time/:id", axum::routing::delete(tracking::delete_time))
        .route("/projects/:id/timer/start", post(tracking::start_timer))
        .route("/timer/stop", post(tracking::stop_timer))
        .route("/timer", get(tracking::running_timer))
        // agenda
        .route("/projects/:id/events", post(tracking::create_event))
        .route(
            "/events/:id",
            put(tracking::update_event).delete(tracking::delete_event),
        )
        // retrospektif
        .route(
            "/projects/:id/retro",
            get(tracking::list_retro).post(tracking::create_retro),
        )
        .route(
            "/retro/:id",
            put(tracking::update_retro).delete(tracking::delete_retro),
        )
        .route("/retro/:id/vote", post(tracking::vote_retro))
        // aktivitas
        .route("/projects/:id/activity", get(tracking::list_activity))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let database_url = std::env::var("DATABASE_URL").map_err(|_| "DATABASE_URL belum diatur")?;
    let jwt_secret = std::env::var("JWT_SECRET").map_err(|_| "JWT_SECRET belum diatur")?;
    if jwt_secret.len() < 16 {
        return Err("JWT_SECRET minimal 16 karakter".into());
    }
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);
    let static_dir = std::env::var("STATIC_DIR").unwrap_or_else(|_| "./static".into());

    let db = PgPoolOptions::new()
        .max_connections(10)
        .connect(&database_url)
        .await?;
    sqlx::migrate!("./migrations").run(&db).await?;

    let mailer = mail::Mailer::from_env()?;
    let state = AppState {
        db,
        jwt_secret: Arc::new(jwt_secret),
        mailer,
    };

    // Frontend (SPA): berkas statis, dan semua rute lain jatuh ke index.html.
    let index = format!("{static_dir}/index.html");
    let spa = ServeDir::new(&static_dir).not_found_service(ServeFile::new(index));

    let app = Router::new()
        .nest("/api", api_routes())
        .fallback_service(spa)
        .with_state(state)
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http());

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!("Rakit berjalan di http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}
