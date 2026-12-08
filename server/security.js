// Kata sandi (scrypt), token sesi (JWT HS256), token acak, dan validasi email.
// Hanya memakai modul bawaan Node: tanpa dependensi tambahan.

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { AppError, badRequest, unauthorized } from './http.js';

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

// ───────── token acak (verifikasi email & undangan) ─────────

/** Token acak 256-bit (hex). Yang dikirim ke email; di database hanya disimpan hash-nya. */
export const newToken = () => crypto.randomBytes(32).toString('hex');
export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// ───────── JWT ─────────

const SESSION_SECONDS = 60 * 60 * 24 * 14;

function secret() {
  const s = process.env.JWT_SECRET || '';
  if (s.length < 16) throw new AppError(500, 'JWT_SECRET belum diatur di server (minimal 16 karakter)');
  return s;
}

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', secret()).update(data).digest();

/** Buat token sesi. Hanya dipanggil untuk akun yang emailnya sudah terverifikasi (klaim ev = true). */
export function makeToken(userId) {
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64u(
    JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS, ev: true }),
  );
  return `${header}.${payload}.${b64u(sign(`${header}.${payload}`))}`;
}

/** Kembalikan id pengguna dari header Authorization, atau lempar 401. */
export function userIdFromRequest(req) {
  const h = req.headers.authorization;
  if (typeof h !== 'string' || !h.startsWith('Bearer ')) throw unauthorized();
  const parts = h.slice(7).split('.');
  if (parts.length !== 3) throw unauthorized();
  const given = Buffer.from(parts[2], 'base64url');
  const expected = sign(`${parts[0]}.${parts[1]}`);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw unauthorized();
  let claims;
  try {
    const head = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    if (head.alg !== 'HS256') throw unauthorized();
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  } catch {
    throw unauthorized();
  }
  if (typeof claims.exp !== 'number' || claims.exp < Date.now() / 1000) throw unauthorized();
  if (claims.ev !== true) throw unauthorized();
  if (typeof claims.sub !== 'string') throw unauthorized();
  return claims.sub;
}

// ───────── email ─────────

const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Rapikan dan validasi alamat email (huruf kecil, domain harus mengandung titik). */
export function normalizeEmail(raw) {
  const email = String(raw ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email) || email.includes('..')) {
    throw badRequest('Format email tidak valid');
  }
  return email;
}
