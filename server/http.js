// Galat terstruktur + validasi input. Pesan galat dikembalikan ke frontend sebagai { error, code? }.

export class AppError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = () => new AppError(404, 'Data tidak ditemukan');
export const unauthorized = () => new AppError(401, 'Silakan masuk terlebih dahulu');
export const badRequest = (m) => new AppError(400, m);
export const conflict = (m) => new AppError(409, m);
export const forbidden = (m) => new AppError(403, m);
export const emailNotVerified = (m) => new AppError(403, m, 'email_not_verified');

/** Pastikan teks wajib terisi. */
export function need(value, label) {
  if (typeof value !== 'string' || value.trim() === '') throw badRequest(`${label} wajib diisi`);
}

const bad = (field) => badRequest(`Isian "${field}" tidak valid`);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/;
const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/** Pembaca isian opsional: undefined, null, atau '' menjadi null; tipe salah ditolak dengan 400. */
export const v = {
  str(x, f) {
    if (x == null) return null;
    if (typeof x !== 'string') throw bad(f);
    return x;
  },
  int(x, f) {
    if (x == null || x === '') return null;
    const n = typeof x === 'string' && /^-?\d+$/.test(x.trim()) ? Number(x) : x;
    if (typeof n !== 'number' || !Number.isInteger(n) || Math.abs(n) > 2_000_000_000) throw bad(f);
    return n;
  },
  num(x, f) {
    if (x == null || x === '') return null;
    const n = typeof x === 'string' ? Number(x) : x;
    if (typeof n !== 'number' || !Number.isFinite(n)) throw bad(f);
    return n;
  },
  bool(x, f) {
    if (x == null) return null;
    if (typeof x !== 'boolean') throw bad(f);
    return x;
  },
  uuid(x, f) {
    if (x == null || x === '') return null;
    if (typeof x !== 'string' || !UUID_RE.test(x)) throw bad(f);
    return x.toLowerCase();
  },
  date(x, f) {
    if (x == null || x === '') return null;
    if (typeof x !== 'string') throw bad(f);
    const m = DATE_RE.exec(x.trim());
    if (!m) throw bad(f);
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) throw bad(f);
    return `${m[1]}-${m[2]}-${m[3]}`;
  },
  /** Jam "HH:MM" atau "HH:MM:SS"; hasil selalu "HH:MM:SS". */
  time(x, f) {
    if (x == null || x === '') return null;
    if (typeof x !== 'string') throw bad(f);
    const m = TIME_RE.exec(x.trim());
    if (!m) throw badRequest('Format jam harus HH:MM');
    const [h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
    if (h > 23 || mi > 59 || s > 59) throw badRequest('Format jam harus HH:MM');
    const p = (n) => String(n).padStart(2, '0');
    return `${p(h)}:${p(mi)}:${p(s)}`;
  },
  strArray(x, f) {
    if (x == null) return null;
    if (!Array.isArray(x) || x.some((i) => typeof i !== 'string')) throw bad(f);
    return x;
  },
};

export const isUuid = (s) => typeof s === 'string' && UUID_RE.test(s);

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Objek isian: body harus berupa objek JSON. */
export function bodyObject(b) {
  if (b == null) return {};
  if (typeof b !== 'object' || Array.isArray(b)) throw badRequest('Isi permintaan tidak valid');
  return b;
}

// ───────── tanggal (YYYY-MM-DD, tanpa zona waktu) ─────────

export function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 0 = Minggu … 6 = Sabtu */
export function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
