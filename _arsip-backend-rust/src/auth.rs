use crate::{
    error::{need, AppError, AppResult},
    models::User,
    AppState,
};
use argon2::{
    password_hash::{
        rand_core::{OsRng, RngCore},
        PasswordHash, PasswordHasher, PasswordVerifier, SaltString,
    },
    Argon2,
};
use axum::{
    async_trait,
    extract::{FromRequestParts, State},
    http::{header, request::Parts},
    Json,
};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

/// Tautan verifikasi berlaku selama ini.
const VERIFY_TTL_HOURS: i64 = 24;
/// Jeda minimal antar pengiriman email verifikasi untuk satu akun (mencegah spam email).
const RESEND_COOLDOWN_SECS: i64 = 60;

#[derive(Serialize, Deserialize)]
struct Claims {
    sub: String,
    exp: usize,
    /// Email sudah diverifikasi. Wajib ada dan true; token lama (tanpa klaim ini) otomatis ditolak.
    ev: bool,
}

/// Pengguna yang sudah terautentikasi (ID dari token JWT).
pub struct AuthUser(pub Uuid);

#[async_trait]
impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let header_value = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or(AppError::Unauthorized)?;
        let token = header_value
            .strip_prefix("Bearer ")
            .ok_or(AppError::Unauthorized)?;
        let data = decode::<Claims>(
            token,
            &DecodingKey::from_secret(state.jwt_secret.as_bytes()),
            &Validation::default(),
        )
        .map_err(|_| AppError::Unauthorized)?;
        if !data.claims.ev {
            return Err(AppError::Unauthorized);
        }
        let id = Uuid::parse_str(&data.claims.sub).map_err(|_| AppError::Unauthorized)?;
        Ok(AuthUser(id))
    }
}

/// Buat token sesi. Hanya dipanggil untuk akun yang emailnya sudah terverifikasi.
fn make_token(state: &AppState, user_id: Uuid) -> AppResult<String> {
    let exp = (chrono::Utc::now().timestamp() + 60 * 60 * 24 * 14) as usize;
    let claims = Claims {
        sub: user_id.to_string(),
        exp,
        ev: true,
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(state.jwt_secret.as_bytes()),
    )
    .map_err(|e| AppError::Internal(e.to_string()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Token acak 256-bit (hex). Yang dikirim ke email; di database hanya disimpan hash-nya.
pub(crate) fn new_token() -> String {
    let mut b = [0u8; 32];
    OsRng.fill_bytes(&mut b);
    hex(&b)
}

pub(crate) fn hash_token(token: &str) -> String {
    hex(Sha256::digest(token.as_bytes()).as_slice())
}

/// Rapikan dan validasi alamat email (format RFC, domain harus mengandung titik).
pub(crate) fn normalize_email(raw: &str) -> AppResult<String> {
    let email = raw.trim().to_lowercase();
    let bad = || AppError::BadRequest("Format email tidak valid".into());
    if email.len() > 254 || email.parse::<lettre::Address>().is_err() {
        return Err(bad());
    }
    let domain = email.rsplit('@').next().unwrap_or("");
    if !domain.contains('.') || domain.starts_with('.') || domain.ends_with('.') {
        return Err(bad());
    }
    Ok(email)
}

/// Apakah email verifikasi untuk akun ini baru saja dikirim?
async fn sent_recently(s: &AppState, user_id: Uuid) -> AppResult<bool> {
    let since = chrono::Utc::now() - chrono::Duration::seconds(RESEND_COOLDOWN_SECS);
    let n: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM email_verifications WHERE user_id = $1 AND created_at > $2",
    )
    .bind(user_id)
    .bind(since)
    .fetch_one(&s.db)
    .await?;
    Ok(n > 0)
}

/// Buat token baru (token lama hangus) lalu kirim emailnya.
async fn send_verification(s: &AppState, user: &User) -> AppResult<()> {
    let token = new_token();
    let expires = chrono::Utc::now() + chrono::Duration::hours(VERIFY_TTL_HOURS);

    let mut tx = s.db.begin().await?;
    sqlx::query("DELETE FROM email_verifications WHERE user_id = $1")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO email_verifications (user_id, token_hash, expires_at) VALUES ($1, $2, $3)")
        .bind(user.id)
        .bind(hash_token(&token))
        .bind(expires)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    s.mailer
        .send_verification(&user.name, &user.email, &token)
        .await
        .map_err(|e| {
            tracing::error!("gagal mengirim email verifikasi ke {}: {e}", user.email);
            AppError::Internal(
                "Email verifikasi gagal dikirim. Coba kirim ulang beberapa saat lagi.".into(),
            )
        })
}

#[derive(Deserialize)]
pub struct RegisterBody {
    name: String,
    email: String,
    password: String,
}

#[derive(Deserialize)]
pub struct LoginBody {
    email: String,
    password: String,
}

#[derive(Deserialize)]
pub struct ResendBody {
    email: String,
}

#[derive(Deserialize)]
pub struct VerifyBody {
    token: String,
}

#[derive(Serialize)]
pub struct AuthResponse {
    token: String,
    user: User,
}

/// Hasil pendaftaran: akun belum aktif sampai email diverifikasi, jadi tidak ada token sesi.
#[derive(Serialize)]
pub struct PendingResponse {
    email: String,
    message: String,
}

#[derive(Serialize)]
pub struct MessageResponse {
    message: String,
}

pub async fn register(
    State(s): State<AppState>,
    Json(b): Json<RegisterBody>,
) -> AppResult<Json<PendingResponse>> {
    need(&b.name, "Nama")?;
    let name = b.name.trim().to_string();
    if name.chars().count() > 100 {
        return Err(AppError::BadRequest("Nama maksimal 100 karakter".into()));
    }
    let email = normalize_email(&b.email)?;
    if b.password.len() < 8 {
        return Err(AppError::BadRequest("Kata sandi minimal 8 karakter".into()));
    }
    if b.password.len() > 128 {
        return Err(AppError::BadRequest("Kata sandi maksimal 128 karakter".into()));
    }
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default()
        .hash_password(b.password.as_bytes(), &salt)
        .map_err(|e| AppError::Internal(e.to_string()))?
        .to_string();

    let existing = sqlx::query_as::<_, User>("SELECT * FROM users WHERE lower(email) = $1")
        .bind(&email)
        .fetch_optional(&s.db)
        .await?;

    let user = match existing {
        // Email sudah terverifikasi: milik orang lain, tidak boleh didaftarkan lagi.
        Some(u) if u.email_verified_at.is_some() => {
            return Err(AppError::Conflict("Email sudah terdaftar".into()));
        }
        // Pernah mendaftar tetapi belum verifikasi: perbarui data dan kirim ulang tautan.
        // Nama dan kata sandi ditimpa dengan isian terbaru, sehingga orang yang menguasai
        // email (yang mengklik tautan) adalah orang yang menentukan kata sandinya.
        Some(u) => {
            if sent_recently(&s, u.id).await? {
                return Err(AppError::BadRequest(
                    "Email verifikasi baru saja dikirim. Tunggu sekitar satu menit lalu coba lagi.".into(),
                ));
            }
            sqlx::query_as::<_, User>(
                "UPDATE users SET name = $2, password_hash = $3 \
                 WHERE id = $1 AND email_verified_at IS NULL RETURNING *",
            )
            .bind(u.id)
            .bind(&name)
            .bind(&hash)
            .fetch_one(&s.db)
            .await?
        }
        None => sqlx::query_as::<_, User>(
            "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING *",
        )
        .bind(&email)
        .bind(&name)
        .bind(&hash)
        .fetch_one(&s.db)
        .await
        .map_err(|e| match AppError::from(e) {
            AppError::Conflict(_) => AppError::Conflict("Email sudah terdaftar".into()),
            other => other,
        })?,
    };

    send_verification(&s, &user).await?;
    Ok(Json(PendingResponse {
        message: "Kami mengirim tautan verifikasi ke email Anda. Buka tautan itu untuk mengaktifkan akun.".into(),
        email: user.email,
    }))
}

pub async fn login(
    State(s): State<AppState>,
    Json(b): Json<LoginBody>,
) -> AppResult<Json<AuthResponse>> {
    let email = b.email.trim().to_lowercase();
    let user = sqlx::query_as::<_, User>("SELECT * FROM users WHERE lower(email) = $1")
        .bind(&email)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::BadRequest("Email atau kata sandi salah".into()))?;

    let parsed =
        PasswordHash::new(&user.password_hash).map_err(|e| AppError::Internal(e.to_string()))?;
    Argon2::default()
        .verify_password(b.password.as_bytes(), &parsed)
        .map_err(|_| AppError::BadRequest("Email atau kata sandi salah".into()))?;

    // Dicek setelah kata sandi benar, supaya status verifikasi tidak bocor ke orang lain.
    if user.email_verified_at.is_none() {
        return Err(AppError::EmailNotVerified(
            "Email Anda belum diverifikasi. Buka tautan di email verifikasi, atau kirim ulang tautannya.".into(),
        ));
    }

    let token = make_token(&s, user.id)?;
    Ok(Json(AuthResponse { token, user }))
}

/// Kirim ulang email verifikasi. Selalu membalas sama, apa pun status emailnya,
/// agar endpoint ini tidak bisa dipakai untuk mengecek email mana yang terdaftar.
pub async fn resend_verification(
    State(s): State<AppState>,
    Json(b): Json<ResendBody>,
) -> AppResult<Json<MessageResponse>> {
    let email = b.email.trim().to_lowercase();
    let user = sqlx::query_as::<_, User>(
        "SELECT * FROM users WHERE lower(email) = $1 AND email_verified_at IS NULL",
    )
    .bind(&email)
    .fetch_optional(&s.db)
    .await?;

    if let Some(user) = user {
        if !sent_recently(&s, user.id).await? {
            send_verification(&s, &user).await?;
        }
    }
    Ok(Json(MessageResponse {
        message: "Jika email itu terdaftar dan belum terverifikasi, tautan baru sudah dikirim.".into(),
    }))
}

/// Tukar token dari tautan email dengan status "terverifikasi".
/// Memakai POST (bukan GET) agar pemindai tautan di aplikasi email tidak memakai tokennya.
pub async fn verify_email(
    State(s): State<AppState>,
    Json(b): Json<VerifyBody>,
) -> AppResult<Json<MessageResponse>> {
    let token = b.token.trim();
    let invalid = || {
        AppError::BadRequest(
            "Tautan verifikasi tidak valid, sudah dipakai, atau sudah kedaluwarsa. \
             Jika email Anda sudah terverifikasi, silakan masuk; jika belum, minta tautan baru."
                .into(),
        )
    };
    if token.is_empty() || token.len() > 128 {
        return Err(invalid());
    }

    let mut tx = s.db.begin().await?;
    let user_id: Option<Uuid> = sqlx::query_scalar(
        "SELECT user_id FROM email_verifications WHERE token_hash = $1 AND expires_at > now() FOR UPDATE",
    )
    .bind(hash_token(token))
    .fetch_optional(&mut *tx)
    .await?;
    let user_id = user_id.ok_or_else(invalid)?;

    sqlx::query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM email_verifications WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    Ok(Json(MessageResponse {
        message: "Email berhasil diverifikasi. Silakan masuk.".into(),
    }))
}

pub async fn me(State(s): State<AppState>, user: AuthUser) -> AppResult<Json<User>> {
    let u = sqlx::query_as::<_, User>("SELECT * FROM users WHERE id = $1")
        .bind(user.0)
        .fetch_one(&s.db)
        .await?;
    Ok(Json(u))
}
