// Pengiriman email lewat SMTP (nodemailer). Dipakai untuk tautan verifikasi akun dan undangan proyek.
//
// Environment:
//   SMTP_HOST      host SMTP (mis. smtp-relay.brevo.com). Bila kosong, email TIDAK dikirim: tautan hanya dicatat
//                  di log fungsi Vercel (verifikasi akun tidak bisa diselesaikan pengguna tanpa SMTP).
//   SMTP_PORT      opsional; bawaan 587 (starttls), 465 (tls), 25 (none)
//   SMTP_USERNAME / SMTP_PASSWORD   kredensial SMTP
//   SMTP_TLS       starttls (bawaan) | tls | none
//   SMTP_FROM      pengirim, mis. `Rakit <no-reply@domain-anda.com>`; alamatnya harus diizinkan penyedia SMTP
//   APP_URL        alamat publik aplikasi untuk membentuk tautan; bila kosong dipakai alamat deployment Vercel

import nodemailer from 'nodemailer';

const env = (k) => (process.env[k] ?? '').trim();

export function smtpConfigured() {
  return env('SMTP_HOST') !== '';
}

/** Alamat dasar untuk tautan di email (tanpa garis miring di akhir). */
export function appUrl(req) {
  const fixed = env('APP_URL');
  if (fixed) return fixed.replace(/\/+$/, '');
  // Di Vercel, pakai alamat yang dikelola Vercel (bukan header Host dari klien, yang bisa dipalsukan).
  if (env('VERCEL_ENV') === 'production' && env('VERCEL_PROJECT_PRODUCTION_URL')) {
    return `https://${env('VERCEL_PROJECT_PRODUCTION_URL')}`;
  }
  if (env('VERCEL_URL')) return `https://${env('VERCEL_URL')}`;
  // Pengembangan lokal.
  const host = String(req?.headers?.host ?? 'localhost:3000');
  return `http://${host}`;
}

let transport;
function getTransport() {
  if (transport) return transport;
  const mode = (env('SMTP_TLS') || 'starttls').toLowerCase();
  if (!['starttls', 'tls', 'ssl', 'none'].includes(mode)) {
    throw new Error(`SMTP_TLS '${mode}' tidak dikenal (pakai starttls, tls, atau none)`);
  }
  const secure = mode === 'tls' || mode === 'ssl';
  const port = Number(env('SMTP_PORT')) || (secure ? 465 : mode === 'none' ? 25 : 587);
  const user = env('SMTP_USERNAME');
  const pass = env('SMTP_PASSWORD');
  transport = nodemailer.createTransport({
    host: env('SMTP_HOST'),
    port,
    secure,
    requireTLS: mode === 'starttls',
    ignoreTLS: mode === 'none',
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transport;
}

function from() {
  return env('SMTP_FROM') || 'Rakit <no-reply@localhost>';
}

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f]/g, '');

export const verifyLink = (base, token) => `${base}/verifikasi?token=${token}`;
export const inviteLink = (base, token) => `${base}/undangan?token=${token}`;

/** Kirim tautan verifikasi. Tanpa SMTP, tautan hanya dicatat di log. Melempar galat bila pengiriman gagal. */
export async function sendVerification({ base, name, to, token }) {
  const link = verifyLink(base, token);
  if (!smtpConfigured()) {
    console.warn(`[SMTP belum diatur] Tautan verifikasi untuk ${to}: ${link}`);
    return;
  }
  const n = clean(name);
  const plain =
    `Halo ${n},\n\n` +
    `Terima kasih sudah mendaftar di Rakit. Buka tautan berikut untuk memverifikasi email Anda:\n\n${link}\n\n` +
    `Tautan berlaku 24 jam. Jika Anda tidak merasa mendaftar, abaikan email ini.\n`;
  const html =
    `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c1b29">` +
    `<h2 style="margin:0 0 12px">Verifikasi email Anda</h2>` +
    `<p>Halo ${esc(n)},</p>` +
    `<p>Terima kasih sudah mendaftar di Rakit. Klik tombol di bawah untuk memverifikasi email Anda.</p>` +
    `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#4a22d6;color:#fff;text-decoration:none;` +
    `padding:12px 22px;border-radius:10px;font-weight:700;display:inline-block">Verifikasi email</a></p>` +
    `<p style="font-size:13px;color:#555">Atau salin tautan ini ke browser:<br>${esc(link)}</p>` +
    `<p style="font-size:13px;color:#555">Tautan berlaku 24 jam. Jika Anda tidak merasa mendaftar, abaikan email ini.</p>` +
    `</div>`;
  await getTransport().sendMail({
    from: from(),
    to,
    subject: 'Verifikasi email akun Rakit',
    text: plain,
    html,
  });
}

/**
 * Kirim email undangan. `true` = terkirim lewat SMTP; `false` = SMTP belum diatur sehingga tautan hanya
 * dicatat di log (pemilik proyek tetap bisa menyalin tautannya dari antarmuka). Melempar galat bila gagal kirim.
 */
export async function sendInvitation({ base, inviter, project, to, token }) {
  const link = inviteLink(base, token);
  if (!smtpConfigured()) {
    console.warn(`[SMTP belum diatur] Tautan undangan untuk ${to} ke proyek "${project}": ${link}`);
    return false;
  }
  const who = clean(inviter);
  const proj = clean(project);
  const plain =
    `Halo,\n\n${who} mengundang Anda untuk bergabung ke proyek "${proj}" di Rakit.\n\n` +
    `Buka tautan berikut untuk menerima undangan:\n\n${link}\n\n` +
    `Anda perlu masuk atau mendaftar dengan alamat email ini (${to}). Tautan berlaku 7 hari. ` +
    `Jika Anda tidak merasa mengenal pengundang, abaikan email ini.\n`;
  const html =
    `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c1b29">` +
    `<h2 style="margin:0 0 12px">Undangan bergabung ke proyek</h2>` +
    `<p><b>${esc(who)}</b> mengundang Anda untuk bergabung ke proyek <b>${esc(proj)}</b> di Rakit.</p>` +
    `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#4a22d6;color:#fff;text-decoration:none;` +
    `padding:12px 22px;border-radius:10px;font-weight:700;display:inline-block">Terima undangan</a></p>` +
    `<p style="font-size:13px;color:#555">Atau salin tautan ini ke browser:<br>${esc(link)}</p>` +
    `<p style="font-size:13px;color:#555">Masuk atau daftar dengan alamat email ini (${esc(to)}). Tautan berlaku 7 hari. ` +
    `Jika Anda tidak merasa mengenal pengundang, abaikan email ini.</p>` +
    `</div>`;
  await getTransport().sendMail({
    from: from(),
    to,
    subject: `${who} mengundang Anda ke proyek ${proj} di Rakit`,
    text: plain,
    html,
  });
  return true;
}
