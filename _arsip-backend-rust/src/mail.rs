//! Pengiriman email lewat SMTP. Dipakai untuk tautan verifikasi akun dan undangan proyek.
//!
//! Konfigurasi (environment):
//!   SMTP_HOST      host SMTP; bila kosong, email TIDAK dikirim dan tautan hanya dicatat di log server
//!   SMTP_PORT      opsional; bawaan 587 (starttls), 465 (tls), 25 (none)
//!   SMTP_USERNAME / SMTP_PASSWORD   kredensial SMTP (opsional)
//!   SMTP_TLS       starttls (bawaan) | tls | none
//!   SMTP_FROM      pengirim, mis. `Rakit <no-reply@domain-anda.com>`
//!   APP_URL        alamat publik aplikasi untuk membentuk tautan, mis. https://rakit.domain-anda.com

use lettre::{
    message::{Mailbox, MultiPart},
    transport::smtp::authentication::Credentials,
    Address, AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use std::time::Duration;

#[derive(Clone)]
pub struct Mailer {
    transport: Option<AsyncSmtpTransport<Tokio1Executor>>,
    from: Mailbox,
    app_url: String,
}

fn env(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

impl Mailer {
    pub fn from_env() -> Result<Self, String> {
        let app_url = env("APP_URL")
            .unwrap_or_else(|| "http://localhost:8080".into())
            .trim_end_matches('/')
            .to_string();

        let from: Mailbox = env("SMTP_FROM")
            .unwrap_or_else(|| "Rakit <no-reply@localhost>".into())
            .parse()
            .map_err(|_| "SMTP_FROM tidak valid. Contoh: Rakit <no-reply@domain-anda.com>".to_string())?;

        let transport = match env("SMTP_HOST") {
            None => {
                tracing::warn!(
                    "SMTP_HOST belum diatur: email verifikasi TIDAK dikirim, tautannya hanya dicatat di log server. \
                     Isi SMTP_* di .env agar pengguna menerima email."
                );
                None
            }
            Some(host) => {
                let mode = env("SMTP_TLS").unwrap_or_else(|| "starttls".into()).to_lowercase();
                let mut builder = match mode.as_str() {
                    "tls" | "ssl" => AsyncSmtpTransport::<Tokio1Executor>::relay(&host),
                    "starttls" => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&host),
                    "none" => Ok(AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&host)),
                    other => return Err(format!("SMTP_TLS '{other}' tidak dikenal (pakai starttls, tls, atau none)")),
                }
                .map_err(|e| format!("SMTP_HOST tidak valid: {e}"))?;

                if let Some(port) = env("SMTP_PORT") {
                    let port: u16 = port.parse().map_err(|_| "SMTP_PORT harus berupa angka".to_string())?;
                    builder = builder.port(port);
                }
                if let (Some(user), Some(pass)) = (env("SMTP_USERNAME"), env("SMTP_PASSWORD")) {
                    builder = builder.credentials(Credentials::new(user, pass));
                }
                Some(builder.timeout(Some(Duration::from_secs(15))).build())
            }
        };

        Ok(Self { transport, from, app_url })
    }

    /// Kirim tautan verifikasi. Tanpa SMTP, tautan hanya dicatat di log (untuk pengembangan lokal).
    pub async fn send_verification(&self, name: &str, to: &str, token: &str) -> Result<(), String> {
        let link = format!("{}/verifikasi?token={}", self.app_url, token);

        let Some(transport) = &self.transport else {
            tracing::warn!("[SMTP belum diatur] Tautan verifikasi untuk {to}: {link}");
            return Ok(());
        };

        let to_addr: Address = to.parse().map_err(|e| format!("alamat tujuan tidak valid: {e}"))?;
        let display_name: String = name.chars().filter(|c| !c.is_control()).collect();
        let recipient = Mailbox::new(Some(display_name.clone()), to_addr);

        let plain = format!(
            "Halo {name},\n\n\
             Terima kasih sudah mendaftar di Rakit. Buka tautan berikut untuk memverifikasi email Anda:\n\n\
             {link}\n\n\
             Tautan berlaku 24 jam. Jika Anda tidak merasa mendaftar, abaikan email ini.\n",
            name = display_name,
        );
        let html = format!(
            "<div style=\"font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c1b29\">\
             <h2 style=\"margin:0 0 12px\">Verifikasi email Anda</h2>\
             <p>Halo {name},</p>\
             <p>Terima kasih sudah mendaftar di Rakit. Klik tombol di bawah untuk memverifikasi email Anda.</p>\
             <p style=\"margin:24px 0\"><a href=\"{link}\" style=\"background:#4a22d6;color:#fff;text-decoration:none;\
             padding:12px 22px;border-radius:10px;font-weight:700;display:inline-block\">Verifikasi email</a></p>\
             <p style=\"font-size:13px;color:#555\">Atau salin tautan ini ke browser:<br>{link}</p>\
             <p style=\"font-size:13px;color:#555\">Tautan berlaku 24 jam. Jika Anda tidak merasa mendaftar, abaikan email ini.</p>\
             </div>",
            name = esc(&display_name),
            link = esc(&link),
        );

        let message = Message::builder()
            .from(self.from.clone())
            .to(recipient)
            .subject("Verifikasi email akun Rakit")
            .multipart(MultiPart::alternative_plain_html(plain, html))
            .map_err(|e| format!("gagal menyusun email: {e}"))?;

        transport.send(message).await.map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Tautan yang dibuka penerima undangan: /undangan?token=...
    pub fn invite_link(&self, token: &str) -> String {
        format!("{}/undangan?token={}", self.app_url, token)
    }

    /// Kirim email undangan ke proyek. `Ok(true)` = terkirim lewat SMTP; `Ok(false)` = SMTP belum
    /// diatur sehingga tautan hanya dicatat di log server (untuk pengembangan lokal).
    pub async fn send_invitation(
        &self,
        inviter: &str,
        project: &str,
        to: &str,
        token: &str,
    ) -> Result<bool, String> {
        let link = self.invite_link(token);

        let Some(transport) = &self.transport else {
            tracing::warn!("[SMTP belum diatur] Tautan undangan untuk {to} ke proyek \"{project}\": {link}");
            return Ok(false);
        };

        let to_addr: Address = to.parse().map_err(|e| format!("alamat tujuan tidak valid: {e}"))?;
        let recipient = Mailbox::new(None, to_addr);
        let inviter: String = inviter.chars().filter(|c| !c.is_control()).collect();
        let project: String = project.chars().filter(|c| !c.is_control()).collect();

        let plain = format!(
            "Halo,\n\n\
             {inviter} mengundang Anda untuk bergabung ke proyek \"{project}\" di Rakit.\n\n\
             Buka tautan berikut untuk menerima undangan:\n\n\
             {link}\n\n\
             Anda perlu masuk atau mendaftar dengan alamat email ini ({to}). Tautan berlaku 7 hari. \
             Jika Anda tidak merasa mengenal pengundang, abaikan email ini.\n",
        );
        let html = format!(
            "<div style=\"font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c1b29\">\
             <h2 style=\"margin:0 0 12px\">Undangan bergabung ke proyek</h2>\
             <p><b>{inviter}</b> mengundang Anda untuk bergabung ke proyek <b>{project}</b> di Rakit.</p>\
             <p style=\"margin:24px 0\"><a href=\"{link}\" style=\"background:#4a22d6;color:#fff;text-decoration:none;\
             padding:12px 22px;border-radius:10px;font-weight:700;display:inline-block\">Terima undangan</a></p>\
             <p style=\"font-size:13px;color:#555\">Atau salin tautan ini ke browser:<br>{link}</p>\
             <p style=\"font-size:13px;color:#555\">Masuk atau daftar dengan alamat email ini ({to}). Tautan berlaku 7 hari. \
             Jika Anda tidak merasa mengenal pengundang, abaikan email ini.</p>\
             </div>",
            inviter = esc(&inviter),
            project = esc(&project),
            link = esc(&link),
            to = esc(to),
        );

        let message = Message::builder()
            .from(self.from.clone())
            .to(recipient)
            .subject(format!("{inviter} mengundang Anda ke proyek {project} di Rakit"))
            .multipart(MultiPart::alternative_plain_html(plain, html))
            .map_err(|e| format!("gagal menyusun email: {e}"))?;

        transport.send(message).await.map_err(|e| e.to_string())?;
        Ok(true)
    }
}
