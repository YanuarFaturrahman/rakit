// Koneksi PostgreSQL (Neon) lewat node-postgres.
//
// Di Vercel, setiap instans fungsi punya pool kecilnya sendiri. Pakai connection string "pooled" Neon
// (host berakhiran -pooler) agar ratusan instans tidak menghabiskan batas koneksi database.

import pg from 'pg';
import { AppError, notFound } from './http.js';

// DATE dikembalikan sebagai teks "YYYY-MM-DD" (bukan objek Date yang bergantung zona waktu server).
pg.types.setTypeParser(1082, (s) => s);
// count(*) dan SUM bertipe bigint dikembalikan sebagai angka biasa.
pg.types.setTypeParser(20, (s) => Number(s));

export function databaseUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
}

let pool;

export function getPool() {
  if (!pool) {
    const connectionString = databaseUrl();
    if (!connectionString) {
      throw new AppError(500, 'DATABASE_URL belum diatur di server');
    }
    pool = new pg.Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
    });
    // Koneksi menganggur yang diputus server tidak boleh menjatuhkan proses.
    pool.on('error', (e) => console.error('pool error:', e.message));
  }
  return pool;
}

/** Jalankan beberapa query dalam satu transaksi. `fn` menerima klien yang punya `.query(text, params)`. */
export async function tx(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* koneksi sudah putus; abaikan */
    }
    throw e;
  } finally {
    client.release();
  }
}

/** `db` bisa pool atau klien transaksi; keduanya punya `.query`. */
export const rows = async (db, text, params = []) => (await db.query(text, params)).rows;
export const maybe = async (db, text, params = []) => (await db.query(text, params)).rows[0] ?? null;
export const one = async (db, text, params = []) => {
  const r = (await db.query(text, params)).rows[0];
  if (!r) throw notFound();
  return r;
};
/** Nilai kolom pertama dari baris pertama (atau undefined bila tak ada baris). */
export const scalar = async (db, text, params = []) => {
  const r = (await db.query(text, params)).rows[0];
  return r ? Object.values(r)[0] : undefined;
};
export const exec = async (db, text, params = []) => (await db.query(text, params)).rowCount ?? 0;

/** Ubah galat database menjadi galat yang ramah untuk pengguna. */
export function mapDbError(e) {
  if (e instanceof AppError) return e;
  switch (e?.code) {
    case '23505':
      return new AppError(409, 'Data tersebut sudah ada atau bentrok dengan data lain');
    case '23503':
      return new AppError(400, 'Referensi data tidak valid');
    case '22P02': // teks tidak valid untuk tipe kolom (mis. UUID/tanggal)
    case '22007':
    case '22008':
    case '22003': // angka di luar jangkauan
    case '23514':
      return new AppError(400, 'Isian tidak valid');
    default:
      return null;
  }
}
