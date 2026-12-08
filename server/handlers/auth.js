// Pendaftaran, verifikasi email, masuk.

import { getPool, tx, maybe, one, scalar } from '../db.js';
import { AppError, badRequest, bodyObject, conflict, emailNotVerified, need, notFound } from '../http.js';
import { appUrl, sendVerification } from '../mail.js';
import {
  hashPassword,
  hashToken,
  makeToken,
  newToken,
  normalizeEmail,
  verifyPassword,
} from '../security.js';

/** Tautan verifikasi berlaku selama ini. */
const VERIFY_TTL_HOURS = 24;
/** Jeda minimal antar pengiriman email verifikasi untuk satu akun (mencegah spam email). */
const RESEND_COOLDOWN_SECS = 60;

/** Bentuk pengguna yang boleh dikirim ke klien (tanpa hash kata sandi). */
export function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    created_at: u.created_at,
    email_verified_at: u.email_verified_at,
  };
}

export async function loadUser(db, id) {
  return one(db, 'SELECT * FROM users WHERE id = $1', [id]);
}

async function sentRecently(db, userId) {
  const since = new Date(Date.now() - RESEND_COOLDOWN_SECS * 1000);
  const n = await scalar(db, 'SELECT count(*) FROM email_verifications WHERE user_id = $1 AND created_at > $2', [
    userId,
    since,
  ]);
  return n > 0;
}

/** Buat token baru (token lama hangus) lalu kirim emailnya. */
async function issueVerification(ctx, user) {
  const token = newToken();
  const expires = new Date(Date.now() + VERIFY_TTL_HOURS * 3600 * 1000);
  await tx(async (c) => {
    await c.query('DELETE FROM email_verifications WHERE user_id = $1', [user.id]);
    await c.query('INSERT INTO email_verifications (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
      user.id,
      hashToken(token),
      expires,
    ]);
  });
  try {
    await sendVerification({ base: appUrl(ctx.req), name: user.name, to: user.email, token });
  } catch (e) {
    console.error(`gagal mengirim email verifikasi ke ${user.email}:`, e.message);
    throw new AppError(500, 'Email verifikasi gagal dikirim. Coba kirim ulang beberapa saat lagi.');
  }
}

export async function register(ctx) {
  const b = bodyObject(ctx.body);
  need(b.name, 'Nama');
  const name = b.name.trim();
  if ([...name].length > 100) throw badRequest('Nama maksimal 100 karakter');
  const email = normalizeEmail(b.email);
  const password = typeof b.password === 'string' ? b.password : '';
  if (password.length < 8) throw badRequest('Kata sandi minimal 8 karakter');
  if (password.length > 128) throw badRequest('Kata sandi maksimal 128 karakter');
  const hash = await hashPassword(password);

  const db = getPool();
  const existing = await maybe(db, 'SELECT * FROM users WHERE lower(email) = $1', [email]);

  let user;
  if (existing && existing.email_verified_at) {
    // Email sudah terverifikasi: milik orang lain, tidak boleh didaftarkan lagi.
    throw conflict('Email sudah terdaftar');
  } else if (existing) {
    // Pernah mendaftar tetapi belum verifikasi: perbarui data dan kirim ulang tautan.
    // Nama dan kata sandi ditimpa dengan isian terbaru, sehingga orang yang menguasai email
    // (yang mengklik tautan) adalah orang yang menentukan kata sandinya.
    if (await sentRecently(db, existing.id)) {
      throw badRequest('Email verifikasi baru saja dikirim. Tunggu sekitar satu menit lalu coba lagi.');
    }
    user = await one(
      db,
      'UPDATE users SET name = $2, password_hash = $3 WHERE id = $1 AND email_verified_at IS NULL RETURNING *',
      [existing.id, name, hash],
    );
  } else {
    try {
      user = await one(db, 'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING *', [
        email,
        name,
        hash,
      ]);
    } catch (e) {
      if (e?.code === '23505') throw conflict('Email sudah terdaftar');
      throw e;
    }
  }

  await issueVerification(ctx, user);
  return {
    email: user.email,
    message: 'Kami mengirim tautan verifikasi ke email Anda. Buka tautan itu untuk mengaktifkan akun.',
  };
}

export async function login(ctx) {
  const b = bodyObject(ctx.body);
  const email = String(b.email ?? '').trim().toLowerCase();
  const password = typeof b.password === 'string' ? b.password : '';
  const wrong = () => badRequest('Email atau kata sandi salah');

  const user = await maybe(getPool(), 'SELECT * FROM users WHERE lower(email) = $1', [email]);
  if (!user) throw wrong();
  if (!(await verifyPassword(password, user.password_hash))) throw wrong();

  // Dicek setelah kata sandi benar, supaya status verifikasi tidak bocor ke orang lain.
  if (!user.email_verified_at) {
    throw emailNotVerified(
      'Email Anda belum diverifikasi. Buka tautan di email verifikasi, atau kirim ulang tautannya.',
    );
  }
  return { token: makeToken(user.id), user: publicUser(user) };
}

/**
 * Kirim ulang email verifikasi. Selalu membalas sama, apa pun status emailnya,
 * agar endpoint ini tidak bisa dipakai untuk mengecek email mana yang terdaftar.
 */
export async function resendVerification(ctx) {
  const b = bodyObject(ctx.body);
  const email = String(b.email ?? '').trim().toLowerCase();
  const db = getPool();
  const user = await maybe(db, 'SELECT * FROM users WHERE lower(email) = $1 AND email_verified_at IS NULL', [email]);
  if (user && !(await sentRecently(db, user.id))) {
    await issueVerification(ctx, user);
  }
  return { message: 'Jika email itu terdaftar dan belum terverifikasi, tautan baru sudah dikirim.' };
}

/**
 * Tukar token dari tautan email dengan status "terverifikasi".
 * Memakai POST (bukan GET) agar pemindai tautan di aplikasi email tidak memakai tokennya.
 */
export async function verifyEmail(ctx) {
  const b = bodyObject(ctx.body);
  const token = typeof b.token === 'string' ? b.token.trim() : '';
  const invalid = () =>
    badRequest(
      'Tautan verifikasi tidak valid, sudah dipakai, atau sudah kedaluwarsa. ' +
        'Jika email Anda sudah terverifikasi, silakan masuk; jika belum, minta tautan baru.',
    );
  if (!token || token.length > 128) throw invalid();

  await tx(async (c) => {
    const row = await maybe(
      c,
      'SELECT user_id FROM email_verifications WHERE token_hash = $1 AND expires_at > now() FOR UPDATE',
      [hashToken(token)],
    );
    if (!row) throw invalid();
    await c.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [
      row.user_id,
    ]);
    await c.query('DELETE FROM email_verifications WHERE user_id = $1', [row.user_id]);
  });
  return { message: 'Email berhasil diverifikasi. Silakan masuk.' };
}

export async function me(ctx) {
  const u = await maybe(getPool(), 'SELECT * FROM users WHERE id = $1', [ctx.userId()]);
  if (!u) throw notFound();
  return publicUser(u);
}
