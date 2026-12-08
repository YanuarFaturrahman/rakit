// Menerapkan migrasi SQL di folder migrations/ ke database (Neon/PostgreSQL), sekali per berkas.
// Aman dijalankan berulang kali. Dipanggil otomatis saat build di Vercel (npm run build) dan manual lewat `npm run migrate`.
//
// Variabel yang dibaca (urutan prioritas): DATABASE_URL_UNPOOLED, POSTGRES_URL_NON_POOLING, DATABASE_URL, POSTGRES_URL.
// SKIP_MIGRATE=1 melewati langkah ini.

import './loadenv.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

if (process.env.SKIP_MIGRATE === '1') {
  console.log('[migrate] SKIP_MIGRATE=1, migrasi dilewati.');
  process.exit(0);
}

const url =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL;

if (!url) {
  console.error(
    '[migrate] DATABASE_URL belum diatur.\n' +
      '  - Di Vercel: Project → Settings → Environment Variables → tambahkan DATABASE_URL (connection string Neon), lalu deploy ulang.\n' +
      '  - Lokal: salin .env.example menjadi .env dan isi DATABASE_URL.',
  );
  process.exit(1);
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

async function connect() {
  let lastError;
  // Neon bisa "tidur" saat tidak dipakai; koneksi pertama kadang butuh beberapa detik atau percobaan ulang.
  for (let attempt = 1; attempt <= 4; attempt++) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 30_000 });
    try {
      await client.connect();
      return client;
    } catch (e) {
      lastError = e;
      console.warn(`[migrate] koneksi gagal (percobaan ${attempt}/4): ${e.message}`);
      await client.end().catch(() => {});
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastError;
}

const client = await connect();
try {
  // Kunci agar dua build bersamaan tidak menjalankan migrasi yang sama.
  await client.query('SELECT pg_advisory_lock(727274)');
  await client.query(
    'CREATE TABLE IF NOT EXISTS _rakit_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())',
  );
  const done = new Set((await client.query('SELECT name FROM _rakit_migrations')).rows.map((r) => r.name));
  let applied = 0;
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    console.log(`[migrate] menerapkan ${file} ...`);
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO _rakit_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      applied++;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(`[migrate] GAGAL pada ${file}: ${e.message}`);
      process.exitCode = 1;
      break;
    }
  }
  if (process.exitCode !== 1) {
    console.log(applied ? `[migrate] selesai: ${applied} migrasi baru diterapkan.` : '[migrate] database sudah terbaru.');
  }
} finally {
  await client.query('SELECT pg_advisory_unlock(727274)').catch(() => {});
  await client.end().catch(() => {});
}
