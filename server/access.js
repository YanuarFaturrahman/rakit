// Otorisasi: siapa boleh mengakses proyek dan turunannya, serta pencatatan aktivitas.

import { exec, maybe } from './db.js';
import { badRequest, forbidden, notFound } from './http.js';

/** Syarat akses: pemilik proyek, atau orang yang sudah menerima undangan ke proyek itu. `$2` = id pengguna. */
const ACCESS_SQL =
  '(p.owner_id = $2 OR EXISTS (SELECT 1 FROM project_collaborators pc WHERE pc.project_id = p.id AND pc.user_id = $2))';

/** Pastikan proyek ada dan pengguna berhak (pemilik atau anggota yang diundang). */
export async function projectAccess(db, projectId, userId) {
  const row = await maybe(db, `SELECT p.* FROM projects p WHERE p.id = $1 AND ${ACCESS_SQL}`, [projectId, userId]);
  if (!row) throw notFound();
  return row;
}

/** Seperti projectAccess, tetapi hanya untuk pemilik proyek. */
export async function projectOwnerOnly(db, projectId, userId) {
  const row = await maybe(db, 'SELECT * FROM projects WHERE id = $1 AND owner_id = $2', [projectId, userId]);
  if (!row) throw forbidden('Hanya pemilik proyek yang dapat melakukan ini');
  return row;
}

const CHILD_TABLES = new Set([
  'teams',
  'roles',
  'members',
  'features',
  'feature_items',
  'sprints',
  'tasks',
  'time_entries',
  'events',
  'retro_items',
]);

function assertTable(table) {
  if (!CHILD_TABLES.has(table)) throw new Error(`tabel tidak dikenal: ${table}`);
}

/** Untuk resource anak (tugas, fitur, dst.): kembalikan project_id bila pengguna berhak mengaksesnya. */
export async function childProject(db, table, id, userId) {
  assertTable(table);
  const row = await maybe(
    db,
    `SELECT c.project_id FROM ${table} c JOIN projects p ON p.id = c.project_id WHERE c.id = $1 AND ${ACCESS_SQL}`,
    [id, userId],
  );
  if (!row) throw notFound();
  return row.project_id;
}

/** Pastikan record rujukan (fitur, sprint, anggota, dst.) memang milik proyek yang sama. */
export async function sameProject(db, table, id, projectId) {
  if (!id) return;
  assertTable(table);
  const row = await maybe(db, `SELECT 1 AS x FROM ${table} WHERE id = $1 AND project_id = $2`, [id, projectId]);
  if (!row) throw badRequest('Referensi data tidak valid untuk proyek ini');
}

/** Hapus record anak setelah memastikan aksesnya. */
export async function deleteChild(db, table, id, userId) {
  await childProject(db, table, id, userId);
  assertTable(table);
  await exec(db, `DELETE FROM ${table} WHERE id = $1`, [id]);
  return { ok: true };
}

/** Catat aktivitas; kegagalan pencatatan tidak boleh menggagalkan permintaan utama. */
export async function log(db, projectId, userId, text) {
  try {
    await db.query('INSERT INTO activity (project_id, user_id, text) VALUES ($1, $2, $3)', [
      projectId,
      userId,
      text,
    ]);
  } catch (e) {
    console.warn('gagal mencatat aktivitas:', e.message);
  }
}

