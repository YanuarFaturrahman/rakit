// Pencatatan waktu, agenda/seremoni, retrospektif, aktivitas.

import { getPool, tx, maybe, one, rows } from '../db.js';
import { childProject, deleteChild, projectAccess, sameProject } from '../access.js';
import { badRequest, bodyObject, clamp, need, v } from '../http.js';

// ───────────────────────── Waktu ─────────────────────────

const TIME_SELECT = `SELECT te.*, t.title AS task_title, p.name AS project_name
     FROM time_entries te
     LEFT JOIN tasks t ON t.id = te.task_id
     JOIN projects p ON p.id = te.project_id`;

/** Baris hasil INSERT/UPDATE ... RETURNING * tidak memuat kolom gabungan; isi dengan null seperti sebelumnya. */
const withJoinCols = (r) => ({ task_title: null, project_name: null, ...r });

export async function listTime(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  await projectAccess(db, pid, ctx.userId());
  return rows(
    db,
    `${TIME_SELECT} WHERE te.project_id = $1
       AND ($2::date IS NULL OR te.work_date >= $2::date)
       AND ($3::date IS NULL OR te.work_date <= $3::date)
     ORDER BY te.work_date DESC, te.id LIMIT 1000`,
    [pid, v.date(ctx.query.from, 'from'), v.date(ctx.query.to, 'to')],
  );
}

export async function logTime(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  const minutes = v.int(b.minutes, 'minutes') ?? 0;
  if (minutes < 1 || minutes > 1440) throw badRequest('Durasi harus antara 1 menit dan 24 jam');
  const workDate = v.date(b.work_date, 'work_date');
  if (!workDate) throw badRequest('Tanggal wajib diisi');
  const taskId = v.uuid(b.task_id, 'task_id');
  const memberId = v.uuid(b.member_id, 'member_id');
  await sameProject(db, 'tasks', taskId, pid);
  await sameProject(db, 'members', memberId, pid);
  const row = await one(
    db,
    `INSERT INTO time_entries (project_id, task_id, member_id, user_id, work_date, minutes, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [pid, taskId, memberId, ctx.userId(), workDate, minutes, v.str(b.note, 'note') ?? ''],
  );
  return withJoinCols(row);
}

export const deleteTime = (ctx) => deleteChild(getPool(), 'time_entries', ctx.params.id, ctx.userId());

const STOP_SQL = `UPDATE time_entries
     SET minutes = GREATEST(1, CEIL(EXTRACT(EPOCH FROM (now() - timer_started_at)) / 60)::int),
         timer_started_at = NULL
     WHERE user_id = $1 AND timer_started_at IS NOT NULL`;

export async function startTimer(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  const workDate = v.date(b.work_date, 'work_date');
  if (!workDate) throw badRequest('Tanggal wajib diisi');
  const taskId = v.uuid(b.task_id, 'task_id');
  const memberId = v.uuid(b.member_id, 'member_id');
  await sameProject(db, 'tasks', taskId, pid);
  await sameProject(db, 'members', memberId, pid);
  const row = await tx(async (c) => {
    // Hanya satu timer yang boleh berjalan pada satu waktu.
    await c.query(STOP_SQL, [ctx.userId()]);
    return one(
      c,
      `INSERT INTO time_entries (project_id, task_id, member_id, user_id, work_date, minutes, note, timer_started_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6, now()) RETURNING *`,
      [pid, taskId, memberId, ctx.userId(), workDate, v.str(b.note, 'note') ?? ''],
    );
  });
  return withJoinCols(row);
}

export async function stopTimer(ctx) {
  const row = await maybe(getPool(), `${STOP_SQL} RETURNING *`, [ctx.userId()]);
  return row ? withJoinCols(row) : null;
}

export async function runningTimer(ctx) {
  return maybe(getPool(), `${TIME_SELECT} WHERE te.user_id = $1 AND te.timer_started_at IS NOT NULL`, [
    ctx.userId(),
  ]);
}

// ───────────────────────── Agenda / seremoni ─────────────────────────

export async function createEvent(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  need(b.title, 'Judul agenda');
  const startsOn = v.date(b.starts_on, 'starts_on');
  if (!startsOn) throw badRequest('Tanggal agenda wajib diisi');
  const sprintId = v.uuid(b.sprint_id, 'sprint_id');
  await sameProject(db, 'sprints', sprintId, pid);
  const time = v.time(b.start_time, 'start_time') ?? '09:00:00';
  const dur = v.int(b.duration_minutes, 'duration_minutes');
  return one(
    db,
    `INSERT INTO events (project_id, sprint_id, kind, title, starts_on, start_time, duration_minutes, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      pid,
      sprintId,
      v.str(b.kind, 'kind') ?? 'meeting',
      b.title.trim(),
      startsOn,
      time,
      clamp(dur ?? 60, 5, 1440),
      v.str(b.notes, 'notes') ?? '',
    ],
  );
}

export async function updateEvent(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  const pid = await childProject(db, 'events', id, ctx.userId());
  need(b.title, 'Judul agenda');
  const startsOn = v.date(b.starts_on, 'starts_on');
  if (!startsOn) throw badRequest('Tanggal agenda wajib diisi');
  const sprintId = v.uuid(b.sprint_id, 'sprint_id');
  await sameProject(db, 'sprints', sprintId, pid);
  const time = v.time(b.start_time, 'start_time') ?? '09:00:00';
  const dur = v.int(b.duration_minutes, 'duration_minutes');
  return one(
    db,
    `UPDATE events SET kind = COALESCE($2, kind), title = $3, starts_on = $4, start_time = $5,
        duration_minutes = COALESCE($6, duration_minutes), sprint_id = $7, notes = COALESCE($8, notes)
      WHERE id = $1 RETURNING *`,
    [
      id,
      v.str(b.kind, 'kind'),
      b.title.trim(),
      startsOn,
      time,
      dur == null ? null : clamp(dur, 5, 1440),
      sprintId,
      v.str(b.notes, 'notes'),
    ],
  );
}

export const deleteEvent = (ctx) => deleteChild(getPool(), 'events', ctx.params.id, ctx.userId());

// ───────────────────────── Retrospektif ─────────────────────────

const KINDS = new Set(['went_well', 'improve', 'action']);

function checkKind(kind) {
  if (kind != null && !KINDS.has(kind)) throw badRequest('Jenis catatan retrospektif tidak valid');
}

export async function listRetro(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  await projectAccess(db, pid, ctx.userId());
  return rows(
    db,
    `SELECT * FROM retro_items WHERE project_id = $1 AND ($2::uuid IS NULL OR sprint_id = $2::uuid)
     ORDER BY votes DESC, created_at`,
    [pid, v.uuid(ctx.query.sprint_id, 'sprint_id')],
  );
}

export async function createRetro(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  const kind = v.str(b.kind, 'kind');
  checkKind(kind);
  if (!kind) throw badRequest('Jenis catatan wajib diisi');
  const sprintId = v.uuid(b.sprint_id, 'sprint_id');
  if (!sprintId) throw badRequest('Sprint wajib dipilih');
  const body = v.str(b.body, 'body') ?? '';
  need(body, 'Isi catatan');
  await sameProject(db, 'sprints', sprintId, pid);
  return one(
    db,
    'INSERT INTO retro_items (project_id, sprint_id, kind, body) VALUES ($1, $2, $3, $4) RETURNING *',
    [pid, sprintId, kind, body.trim()],
  );
}

export async function updateRetro(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  await childProject(db, 'retro_items', id, ctx.userId());
  const kind = v.str(b.kind, 'kind');
  checkKind(kind);
  const body = v.str(b.body, 'body');
  return one(
    db,
    `UPDATE retro_items SET kind = COALESCE($2, kind), body = COALESCE($3, body), done = COALESCE($4, done)
      WHERE id = $1 RETURNING *`,
    [id, kind, body && body.trim() ? body.trim() : null, v.bool(b.done, 'done')],
  );
}

export async function voteRetro(ctx) {
  const db = getPool();
  await childProject(db, 'retro_items', ctx.params.id, ctx.userId());
  return one(db, 'UPDATE retro_items SET votes = votes + 1 WHERE id = $1 RETURNING *', [ctx.params.id]);
}

export const deleteRetro = (ctx) => deleteChild(getPool(), 'retro_items', ctx.params.id, ctx.userId());

// ───────────────────────── Aktivitas ─────────────────────────

export async function listActivity(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  await projectAccess(db, pid, ctx.userId());
  return rows(
    db,
    `SELECT a.id, a.project_id, a.text, a.created_at, u.name AS actor
       FROM activity a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.project_id = $1 ORDER BY a.created_at DESC LIMIT 40`,
    [pid],
  );
}
