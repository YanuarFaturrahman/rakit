// Tim, peran, anggota, fitur & checklist, sprint, tugas.

import { getPool, tx, exec, maybe, one, scalar } from '../db.js';
import { childProject, deleteChild, log, projectAccess, sameProject } from '../access.js';
import {
  addDays,
  badRequest,
  bodyObject,
  clamp,
  conflict,
  need,
  todayUtc,
  v,
  weekday,
} from '../http.js';

const ok = () => ({ ok: true });

// ───────────────────────── Tim ─────────────────────────

export async function createTeam(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  need(b.name, 'Nama tim');
  return one(
    db,
    `INSERT INTO teams (project_id, name, focus, color, position)
     VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(position), 0) + 1 FROM teams WHERE project_id = $1)) RETURNING *`,
    [pid, b.name.trim(), v.str(b.focus, 'focus') ?? '', v.str(b.color, 'color') ?? '#6D3AE0'],
  );
}

export async function updateTeam(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  await childProject(db, 'teams', id, ctx.userId());
  need(b.name, 'Nama tim');
  return one(
    db,
    'UPDATE teams SET name = $2, focus = COALESCE($3, focus), color = COALESCE($4, color) WHERE id = $1 RETURNING *',
    [id, b.name.trim(), v.str(b.focus, 'focus'), v.str(b.color, 'color')],
  );
}

export const deleteTeam = (ctx) => deleteChild(getPool(), 'teams', ctx.params.id, ctx.userId());

// ───────────────────────── Peran ─────────────────────────

export async function createRole(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  need(b.name, 'Nama peran');
  return one(
    db,
    `INSERT INTO roles (project_id, name, kind, color, responsibilities, position)
     VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(MAX(position), 0) + 1 FROM roles WHERE project_id = $1)) RETURNING *`,
    [
      pid,
      b.name.trim(),
      v.str(b.kind, 'kind') ?? 'developer',
      v.str(b.color, 'color') ?? '#4A22D6',
      v.strArray(b.responsibilities, 'responsibilities') ?? [],
    ],
  );
}

export async function updateRole(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  await childProject(db, 'roles', id, ctx.userId());
  need(b.name, 'Nama peran');
  return one(
    db,
    `UPDATE roles SET name = $2, kind = COALESCE($3, kind), color = COALESCE($4, color),
        responsibilities = COALESCE($5, responsibilities) WHERE id = $1 RETURNING *`,
    [
      id,
      b.name.trim(),
      v.str(b.kind, 'kind'),
      v.str(b.color, 'color'),
      v.strArray(b.responsibilities, 'responsibilities'),
    ],
  );
}

export const deleteRole = (ctx) => deleteChild(getPool(), 'roles', ctx.params.id, ctx.userId());

// ───────────────────────── Anggota ─────────────────────────

export async function createMember(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  need(b.name, 'Nama anggota');
  const teamId = v.uuid(b.team_id, 'team_id');
  const roleId = v.uuid(b.role_id, 'role_id');
  await sameProject(db, 'teams', teamId, pid);
  await sameProject(db, 'roles', roleId, pid);
  const m = await one(
    db,
    `INSERT INTO members (project_id, team_id, role_id, name, email, capacity_hours, color)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, '#6D3AE0')) RETURNING *`,
    [
      pid,
      teamId,
      roleId,
      b.name.trim(),
      v.str(b.email, 'email') ?? '',
      clamp(v.int(b.capacity_hours, 'capacity_hours') ?? 30, 1, 80),
      v.str(b.color, 'color'),
    ],
  );
  await log(db, pid, ctx.userId(), `menambahkan anggota ${m.name}`);
  return m;
}

export async function updateMember(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  const pid = await childProject(db, 'members', id, ctx.userId());
  need(b.name, 'Nama anggota');
  const teamId = v.uuid(b.team_id, 'team_id');
  const roleId = v.uuid(b.role_id, 'role_id');
  await sameProject(db, 'teams', teamId, pid);
  await sameProject(db, 'roles', roleId, pid);
  const cap = v.int(b.capacity_hours, 'capacity_hours');
  return one(
    db,
    `UPDATE members SET name = $2, email = COALESCE($3, email), team_id = $4, role_id = $5,
        capacity_hours = COALESCE($6, capacity_hours), color = COALESCE($7, color) WHERE id = $1 RETURNING *`,
    [id, b.name.trim(), v.str(b.email, 'email'), teamId, roleId, cap == null ? null : clamp(cap, 1, 80), v.str(b.color, 'color')],
  );
}

export const deleteMember = (ctx) => deleteChild(getPool(), 'members', ctx.params.id, ctx.userId());

// ───────────────────────── Fitur & checklist ─────────────────────────

function checkDates(start, end) {
  if (start && end && end < start) throw badRequest('Tanggal selesai tidak boleh sebelum tanggal mulai');
}

export async function createFeature(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  need(b.title, 'Judul fitur');
  const start = v.date(b.start_date, 'start_date');
  const due = v.date(b.due_date, 'due_date');
  checkDates(start, due);
  const teamId = v.uuid(b.team_id, 'team_id');
  await sameProject(db, 'teams', teamId, pid);
  const f = await one(
    db,
    `INSERT INTO features (project_id, team_id, title, description, priority, start_date, due_date, points, position)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, (SELECT COALESCE(MAX(position), 0) + 1 FROM features WHERE project_id = $1))
     RETURNING *`,
    [
      pid,
      teamId,
      b.title.trim(),
      v.str(b.description, 'description') ?? '',
      v.str(b.priority, 'priority') ?? 'medium',
      start,
      due,
      Math.max(0, v.int(b.points, 'points') ?? 0),
    ],
  );
  await log(db, pid, ctx.userId(), `menambahkan fitur “${f.title}”`);
  return f;
}

export async function updateFeature(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  const pid = await childProject(db, 'features', id, ctx.userId());
  need(b.title, 'Judul fitur');
  const start = v.date(b.start_date, 'start_date');
  const due = v.date(b.due_date, 'due_date');
  checkDates(start, due);
  const teamId = v.uuid(b.team_id, 'team_id');
  await sameProject(db, 'teams', teamId, pid);
  const before = await scalar(db, 'SELECT status FROM features WHERE id = $1', [id]);
  const points = v.int(b.points, 'points');
  const f = await one(
    db,
    `UPDATE features SET title = $2, description = COALESCE($3, description), team_id = $4,
        priority = COALESCE($5, priority), status = COALESCE($6::text, status),
        start_date = $7, due_date = $8, points = COALESCE($9, points),
        completed_at = CASE WHEN COALESCE($6::text, status) = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END
      WHERE id = $1 RETURNING *`,
    [
      id,
      b.title.trim(),
      v.str(b.description, 'description'),
      teamId,
      v.str(b.priority, 'priority'),
      v.str(b.status, 'status'),
      start,
      due,
      points == null ? null : Math.max(0, points),
    ],
  );
  if (f.status === 'done') {
    // Fitur ditandai selesai: seluruh checklist ikut tercentang.
    await exec(
      db,
      'UPDATE feature_items SET done = true, done_at = COALESCE(done_at, now()) WHERE feature_id = $1',
      [id],
    );
    if (before !== 'done') await log(db, pid, ctx.userId(), `menyelesaikan fitur “${f.title}”`);
  }
  return f;
}

export const deleteFeature = (ctx) => deleteChild(getPool(), 'features', ctx.params.id, ctx.userId());

/** Hitung ulang status fitur dari checklist-nya. Mengembalikan { before, after, title }. */
async function recalcFeature(db, featureId) {
  const before = await scalar(db, 'SELECT status FROM features WHERE id = $1', [featureId]);
  const row = await one(
    db,
    `UPDATE features f SET
        status = CASE
            WHEN (SELECT count(*) FROM feature_items WHERE feature_id = f.id) = 0 THEN f.status
            WHEN (SELECT count(*) FROM feature_items WHERE feature_id = f.id AND NOT done) = 0 THEN 'done'
            WHEN f.status = 'blocked' THEN 'blocked'
            WHEN (SELECT count(*) FROM feature_items WHERE feature_id = f.id AND done) > 0 THEN 'in_progress'
            ELSE 'todo' END,
        completed_at = CASE
            WHEN (SELECT count(*) FROM feature_items WHERE feature_id = f.id) > 0
             AND (SELECT count(*) FROM feature_items WHERE feature_id = f.id AND NOT done) = 0
            THEN COALESCE(f.completed_at, now()) ELSE NULL END
      WHERE f.id = $1 RETURNING f.status, f.title`,
    [featureId],
  );
  return { before, after: row.status, title: row.title };
}

export async function createItem(ctx) {
  const db = getPool();
  const fid = ctx.params.id;
  const b = bodyObject(ctx.body);
  const pid = await childProject(db, 'features', fid, ctx.userId());
  const title = v.str(b.title, 'title') ?? '';
  need(title, 'Judul checklist');
  const it = await one(
    db,
    `INSERT INTO feature_items (feature_id, project_id, title, position)
     VALUES ($1, $2, $3, (SELECT COALESCE(MAX(position), 0) + 1 FROM feature_items WHERE feature_id = $1)) RETURNING *`,
    [fid, pid, title.trim()],
  );
  await recalcFeature(db, fid);
  return it;
}

export async function updateItem(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  const pid = await childProject(db, 'feature_items', id, ctx.userId());
  const title = v.str(b.title, 'title');
  const it = await one(
    db,
    `UPDATE feature_items SET title = COALESCE($2, title), done = COALESCE($3, done),
        done_at = CASE WHEN COALESCE($3, done) THEN COALESCE(done_at, now()) ELSE NULL END
      WHERE id = $1 RETURNING *`,
    [id, title && title.trim() ? title.trim() : null, v.bool(b.done, 'done')],
  );
  const { before, after, title: featureTitle } = await recalcFeature(db, it.feature_id);
  if (before !== 'done' && after === 'done') {
    await log(db, pid, ctx.userId(), `menyelesaikan fitur “${featureTitle}”`);
  }
  return it;
}

export async function deleteItem(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  await childProject(db, 'feature_items', id, ctx.userId());
  const fid = await scalar(db, 'DELETE FROM feature_items WHERE id = $1 RETURNING feature_id', [id]);
  if (fid) await recalcFeature(db, fid);
  return ok();
}

// ───────────────────────── Sprint ─────────────────────────

const isWeekend = (d) => weekday(d) === 0 || weekday(d) === 6;

function workdayForward(d) {
  while (isWeekend(d)) d = addDays(d, 1);
  return d;
}

function workdayBack(d) {
  while (isWeekend(d)) d = addDays(d, -1);
  return d;
}

/** Baca pengaturan seremoni; null bila seremoni dimatikan. */
function ceremony(settings, key, defTime, defMinutes) {
  const c = settings?.ceremonies?.[key];
  if (c?.on === false) return null;
  let time = defTime;
  if (typeof c?.time === 'string') {
    try {
      time = v.time(c.time, 'time');
    } catch {
      time = defTime;
    }
  }
  const dur = Number.isInteger(c?.duration) ? c.duration : defMinutes;
  return { time, minutes: dur };
}

/** Buat jadwal planning (hari pertama) serta review dan retrospektif (hari terakhir) sebuah sprint. */
export async function seedCeremonies(db, projectId, sprint, settings) {
  if (settings?.auto_ceremonies === false) return;
  const plan = ceremony(settings, 'planning', '09:00:00', 120);
  const review = ceremony(settings, 'review', '14:00:00', 60);
  const retro = ceremony(settings, 'retro', '15:30:00', 60);
  const items = [
    plan && ['planning', `Sprint Planning · ${sprint.name}`, workdayForward(sprint.start_date), plan],
    review && ['review', `Sprint Review · ${sprint.name}`, workdayBack(sprint.end_date), review],
    retro && ['retro', `Retrospektif · ${sprint.name}`, workdayBack(sprint.end_date), retro],
  ].filter(Boolean);
  for (const [kind, title, date, c] of items) {
    await db.query(
      `INSERT INTO events (project_id, sprint_id, kind, title, starts_on, start_time, duration_minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [projectId, sprint.id, kind, title, date, c.time, clamp(c.minutes, 5, 1440)],
    );
  }
}

export async function createSprint(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  const project = await projectAccess(db, pid, ctx.userId());
  const lastEnd = await scalar(db, 'SELECT MAX(end_date) FROM sprints WHERE project_id = $1', [pid]);
  const start = v.date(b.start_date, 'start_date') ?? (lastEnd ? addDays(lastEnd, 1) : todayUtc());
  const end = v.date(b.end_date, 'end_date') ?? addDays(start, project.sprint_length_days - 1);
  checkDates(start, end);
  const givenName = v.str(b.name, 'name');
  const goal = v.str(b.goal, 'goal') ?? '';

  return tx(async (c) => {
    const number = await scalar(c, 'SELECT COALESCE(MAX(number), 0) + 1 FROM sprints WHERE project_id = $1', [pid]);
    const name = givenName && givenName.trim() ? givenName.trim() : `Sprint ${number}`;
    const sprint = await one(
      c,
      'INSERT INTO sprints (project_id, number, name, goal, start_date, end_date) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [pid, number, name, goal, start, end],
    );
    await seedCeremonies(c, pid, sprint, project.settings);
    return sprint;
  });
}

export async function updateSprint(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  await childProject(db, 'sprints', id, ctx.userId());
  const start = v.date(b.start_date, 'start_date');
  const end = v.date(b.end_date, 'end_date');
  checkDates(start, end);
  const name = v.str(b.name, 'name');
  return one(
    db,
    `UPDATE sprints SET name = COALESCE($2, name), goal = COALESCE($3, goal),
        start_date = COALESCE($4, start_date), end_date = COALESCE($5, end_date) WHERE id = $1 RETURNING *`,
    [id, name && name.trim() ? name : null, v.str(b.goal, 'goal'), start, end],
  );
}

export const deleteSprint = (ctx) => deleteChild(getPool(), 'sprints', ctx.params.id, ctx.userId());

export async function startSprint(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const pid = await childProject(db, 'sprints', id, ctx.userId());
  const current = await one(db, 'SELECT * FROM sprints WHERE id = $1', [id]);
  if (current.status !== 'planned') throw badRequest('Hanya sprint berstatus “direncanakan” yang bisa dimulai');
  const active = await maybe(db, "SELECT id FROM sprints WHERE project_id = $1 AND status = 'active'", [pid]);
  if (active) throw conflict('Masih ada sprint aktif. Selesaikan dulu sebelum memulai sprint baru.');

  const sp = await tx(async (c) => {
    await c.query("UPDATE tasks SET status = 'todo' WHERE sprint_id = $1 AND status = 'backlog'", [id]);
    const committed = await scalar(c, 'SELECT COALESCE(SUM(points), 0)::int FROM tasks WHERE sprint_id = $1', [id]);
    return one(c, "UPDATE sprints SET status = 'active', committed_points = $2 WHERE id = $1 RETURNING *", [
      id,
      committed,
    ]);
  });
  await log(db, pid, ctx.userId(), `memulai ${sp.name}`);
  return sp;
}

export async function completeSprint(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  const pid = await childProject(db, 'sprints', id, ctx.userId());
  const moveTo = v.uuid(b.move_to, 'move_to');
  const current = await one(db, 'SELECT * FROM sprints WHERE id = $1', [id]);
  if (current.status !== 'active') throw badRequest('Hanya sprint aktif yang bisa diselesaikan');
  if (moveTo) {
    const okNext = await maybe(
      db,
      "SELECT 1 AS x FROM sprints WHERE id = $1 AND project_id = $2 AND status = 'planned'",
      [moveTo, pid],
    );
    if (!okNext) throw badRequest('Sprint tujuan harus berstatus direncanakan');
  }

  const sp = await tx(async (c) => {
    const completed = await scalar(
      c,
      "SELECT COALESCE(SUM(points), 0)::int FROM tasks WHERE sprint_id = $1 AND status = 'done'",
      [id],
    );
    // Pekerjaan yang belum selesai kembali ke tahap perencanaan (backlog atau sprint berikutnya).
    await c.query(
      "UPDATE tasks SET sprint_id = $2, status = 'backlog', started_at = NULL WHERE sprint_id = $1 AND status <> 'done'",
      [id, moveTo],
    );
    return one(c, "UPDATE sprints SET status = 'completed', completed_points = $2 WHERE id = $1 RETURNING *", [
      id,
      completed,
    ]);
  });
  await log(
    db,
    pid,
    ctx.userId(),
    `menyelesaikan ${sp.name} (${sp.completed_points} dari ${sp.committed_points} poin)`,
  );
  return sp;
}

// ───────────────────────── Tugas ─────────────────────────

function checkStatus(status) {
  if (status != null && (status.trim() === '' || status.length > 40)) throw badRequest('Status tidak valid');
}

export async function createTask(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  await projectAccess(db, pid, ctx.userId());
  need(b.title, 'Judul tugas');
  const status = v.str(b.status, 'status');
  checkStatus(status);
  const featureId = v.uuid(b.feature_id, 'feature_id');
  const sprintId = v.uuid(b.sprint_id, 'sprint_id');
  const assigneeId = v.uuid(b.assignee_id, 'assignee_id');
  await sameProject(db, 'features', featureId, pid);
  await sameProject(db, 'sprints', sprintId, pid);
  await sameProject(db, 'members', assigneeId, pid);
  return one(
    db,
    `INSERT INTO tasks (project_id, feature_id, sprint_id, assignee_id, title, description, status, priority,
            points, estimate_minutes, due_date, blocked, blocked_reason, position, started_at, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
            (SELECT COALESCE(MAX(position), 0) + 1 FROM tasks WHERE project_id = $1),
            CASE WHEN $7 IN ('backlog', 'todo') THEN NULL ELSE now() END,
            CASE WHEN $7 = 'done' THEN now() ELSE NULL END)
     RETURNING *`,
    [
      pid,
      featureId,
      sprintId,
      assigneeId,
      b.title.trim(),
      v.str(b.description, 'description') ?? '',
      status ?? 'backlog',
      v.str(b.priority, 'priority') ?? 'medium',
      Math.max(0, v.int(b.points, 'points') ?? 0),
      Math.max(0, v.int(b.estimate_minutes, 'estimate_minutes') ?? 0),
      v.date(b.due_date, 'due_date'),
      v.bool(b.blocked, 'blocked') ?? false,
      v.str(b.blocked_reason, 'blocked_reason') ?? '',
    ],
  );
}

export async function updateTask(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  const pid = await childProject(db, 'tasks', id, ctx.userId());
  need(b.title, 'Judul tugas');
  const status = v.str(b.status, 'status');
  checkStatus(status);
  const featureId = v.uuid(b.feature_id, 'feature_id');
  const sprintId = v.uuid(b.sprint_id, 'sprint_id');
  const assigneeId = v.uuid(b.assignee_id, 'assignee_id');
  await sameProject(db, 'features', featureId, pid);
  await sameProject(db, 'sprints', sprintId, pid);
  await sameProject(db, 'members', assigneeId, pid);
  const before = await scalar(db, 'SELECT status FROM tasks WHERE id = $1', [id]);
  const points = v.int(b.points, 'points');
  const est = v.int(b.estimate_minutes, 'estimate_minutes');
  const t = await one(
    db,
    `UPDATE tasks SET title = $2, description = COALESCE($3, description), feature_id = $4, sprint_id = $5,
        assignee_id = $6, status = COALESCE($7::text, status), priority = COALESCE($8, priority),
        points = COALESCE($9, points), estimate_minutes = COALESCE($10, estimate_minutes), due_date = $11,
        blocked = COALESCE($12, blocked), blocked_reason = COALESCE($13, blocked_reason),
        completed_at = CASE WHEN COALESCE($7::text, status) = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END,
        started_at = CASE WHEN COALESCE($7::text, status) IN ('backlog', 'todo') THEN NULL ELSE COALESCE(started_at, now()) END
      WHERE id = $1 RETURNING *`,
    [
      id,
      b.title.trim(),
      v.str(b.description, 'description'),
      featureId,
      sprintId,
      assigneeId,
      status,
      v.str(b.priority, 'priority'),
      points == null ? null : Math.max(0, points),
      est == null ? null : Math.max(0, est),
      v.date(b.due_date, 'due_date'),
      v.bool(b.blocked, 'blocked'),
      v.str(b.blocked_reason, 'blocked_reason'),
    ],
  );
  if (t.status === 'done' && before !== 'done') await log(db, pid, ctx.userId(), `menyelesaikan tugas “${t.title}”`);
  return t;
}

export async function moveTask(ctx) {
  const db = getPool();
  const id = ctx.params.id;
  const b = bodyObject(ctx.body);
  const pid = await childProject(db, 'tasks', id, ctx.userId());
  const status = v.str(b.status, 'status');
  if (status == null) throw badRequest('Status wajib diisi');
  checkStatus(status);
  const before = await scalar(db, 'SELECT status FROM tasks WHERE id = $1', [id]);
  const t = await one(
    db,
    `UPDATE tasks SET status = $2::text, position = COALESCE($3, position),
        completed_at = CASE WHEN $2::text = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END,
        started_at = CASE WHEN $2::text IN ('backlog', 'todo') THEN NULL ELSE COALESCE(started_at, now()) END
      WHERE id = $1 RETURNING *`,
    [id, status, v.num(b.position, 'position')],
  );
  if (t.status === 'done' && before !== 'done') await log(db, pid, ctx.userId(), `menyelesaikan tugas “${t.title}”`);
  return t;
}

export const deleteTask = (ctx) => deleteChild(getPool(), 'tasks', ctx.params.id, ctx.userId());
