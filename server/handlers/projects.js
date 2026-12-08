// Proyek: daftar, buat (wizard), bundel data, ubah, hapus.

import { getPool, tx, exec, maybe, one, rows } from '../db.js';
import { log, projectAccess } from '../access.js';
import { addDays, bodyObject, clamp, need, notFound, todayUtc, v } from '../http.js';
import { seedCeremonies } from './planning.js';

const PALETTE = ['#6D3AE0', '#1FBF8F', '#3B6CF6', '#F5A524', '#F0568B', '#0EA5C6', '#8B5CF6', '#EF6C4D'];

const list = (x) => (Array.isArray(x) ? x : []);
const index = (ids, ix) => (Number.isInteger(ix) && ix >= 0 && ix < ids.length ? ids[ix] : null);

export async function listProjects(ctx) {
  return rows(
    getPool(),
    `SELECT p.*,
        (SELECT count(*) FROM members m WHERE m.project_id = p.id) AS member_count,
        (SELECT count(*) FROM features f WHERE f.project_id = p.id) AS feature_total,
        (SELECT count(*) FROM features f WHERE f.project_id = p.id AND f.status = 'done') AS feature_done,
        (SELECT count(*) FROM tasks t WHERE t.project_id = p.id) AS task_total,
        (SELECT count(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done') AS task_done,
        (p.owner_id = $1) AS is_owner
       FROM projects p
      WHERE p.owner_id = $1
         OR EXISTS (SELECT 1 FROM project_collaborators c WHERE c.project_id = p.id AND c.user_id = $1)
      ORDER BY p.created_at DESC`,
    [ctx.userId()],
  );
}

export async function createProject(ctx) {
  const b = bodyObject(ctx.body);
  const uid = ctx.userId();
  need(b.name, 'Nama proyek');
  const length = clamp(v.int(b.sprint_length_days, 'sprint_length_days') ?? 14, 3, 42);
  const settings =
    b.settings && typeof b.settings === 'object' && !Array.isArray(b.settings) ? b.settings : {};
  const key = String(v.str(b.key, 'key') ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  const startDate = v.date(b.start_date, 'start_date');
  const targetDate = v.date(b.target_date, 'target_date');
  const focus = clamp(v.num(b.focus_factor, 'focus_factor') ?? 0.7, 0.2, 1.0);

  const teams = list(b.teams);
  const roles = list(b.roles);
  const members = list(b.members);
  const features = list(b.features);
  // Validasi seluruh isian sebelum membuka transaksi.
  teams.forEach((t) => need(t?.name, 'Nama tim'));
  roles.forEach((r) => need(r?.name, 'Nama peran'));
  members.forEach((m) => need(m?.name, 'Nama anggota'));
  features.forEach((f) => need(f?.title, 'Judul fitur'));

  const project = await tx(async (c) => {
    const p = await one(
      c,
      `INSERT INTO projects (owner_id, name, key, description, start_date, target_date, methodology, sprint_length_days, focus_factor, settings)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [
        uid,
        b.name.trim(),
        key,
        v.str(b.description, 'description') ?? '',
        startDate,
        targetDate,
        v.str(b.methodology, 'methodology') ?? 'hybrid',
        length,
        focus,
        JSON.stringify(settings),
      ],
    );

    const teamIds = [];
    for (const [i, t] of teams.entries()) {
      const r = await one(
        c,
        'INSERT INTO teams (project_id, name, focus, color, position) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [p.id, t.name.trim(), v.str(t.focus, 'focus') ?? '', v.str(t.color, 'color') ?? '#6D3AE0', i],
      );
      teamIds.push(r.id);
    }

    const roleIds = [];
    for (const [i, r0] of roles.entries()) {
      const r = await one(
        c,
        'INSERT INTO roles (project_id, name, kind, color, responsibilities, position) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [
          p.id,
          r0.name.trim(),
          v.str(r0.kind, 'kind') ?? 'developer',
          v.str(r0.color, 'color') ?? '#4A22D6',
          v.strArray(r0.responsibilities, 'responsibilities') ?? [],
          i,
        ],
      );
      roleIds.push(r.id);
    }

    for (const [i, m] of members.entries()) {
      await c.query(
        'INSERT INTO members (project_id, team_id, role_id, name, email, capacity_hours, color) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          p.id,
          index(teamIds, m.team_index),
          index(roleIds, m.role_index),
          m.name.trim(),
          v.str(m.email, 'email') ?? '',
          clamp(v.int(m.capacity_hours, 'capacity_hours') ?? 30, 1, 80),
          PALETTE[i % PALETTE.length],
        ],
      );
    }

    for (const [i, f] of features.entries()) {
      const fr = await one(
        c,
        'INSERT INTO features (project_id, team_id, title, description, priority, points, position) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
        [
          p.id,
          index(teamIds, f.team_index),
          f.title.trim(),
          v.str(f.description, 'description') ?? '',
          v.str(f.priority, 'priority') ?? 'medium',
          v.int(f.points, 'points') ?? 0,
          i,
        ],
      );
      for (const [j, it] of list(f.items).entries()) {
        if (typeof it !== 'string') continue;
        await c.query('INSERT INTO feature_items (feature_id, project_id, title, position) VALUES ($1, $2, $3, $4)', [
          fr.id,
          p.id,
          it,
          j,
        ]);
      }
    }

    // Sprint pertama langsung disiapkan beserta jadwal seremoninya.
    const start = startDate ?? todayUtc();
    const end = addDays(start, length - 1);
    const sprint = await one(
      c,
      `INSERT INTO sprints (project_id, number, name, start_date, end_date) VALUES ($1, 1, 'Sprint 1', $2, $3) RETURNING *`,
      [p.id, start, end],
    );
    await seedCeremonies(c, p.id, sprint, settings);
    return p;
  });

  await log(getPool(), project.id, uid, 'membuat proyek');
  return project;
}

/** Seluruh data proyek dalam satu panggilan; frontend menghitung turunannya. */
export async function bundle(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const project = await projectAccess(db, pid, ctx.userId());
  const myRole = project.owner_id === ctx.userId() ? 'owner' : 'member';
  const [teams, roles, members, features, items, sprints, tasks, events] = await Promise.all([
    rows(db, 'SELECT * FROM teams WHERE project_id = $1 ORDER BY position, name', [pid]),
    rows(db, 'SELECT * FROM roles WHERE project_id = $1 ORDER BY position, name', [pid]),
    rows(db, 'SELECT * FROM members WHERE project_id = $1 ORDER BY name', [pid]),
    rows(db, 'SELECT * FROM features WHERE project_id = $1 ORDER BY position, created_at', [pid]),
    rows(db, 'SELECT * FROM feature_items WHERE project_id = $1 ORDER BY position, title', [pid]),
    rows(db, 'SELECT * FROM sprints WHERE project_id = $1 ORDER BY number', [pid]),
    rows(db, 'SELECT * FROM tasks WHERE project_id = $1 ORDER BY position, created_at', [pid]),
    rows(db, 'SELECT * FROM events WHERE project_id = $1 ORDER BY starts_on, start_time', [pid]),
  ]);
  return { project, teams, roles, members, features, items, sprints, tasks, events, my_role: myRole };
}

export async function updateProject(ctx) {
  const b = bodyObject(ctx.body);
  need(b.name, 'Nama proyek');
  const key = v.str(b.key, 'key');
  const length = v.int(b.sprint_length_days, 'sprint_length_days');
  const focus = v.num(b.focus_factor, 'focus_factor');
  const settings = b.settings && typeof b.settings === 'object' && !Array.isArray(b.settings) ? b.settings : null;
  const p = await maybe(
    getPool(),
    `UPDATE projects SET name = $3, key = COALESCE($4, key), description = COALESCE($5, description),
        status = COALESCE($6, status), start_date = $7, target_date = $8,
        methodology = COALESCE($9, methodology), sprint_length_days = COALESCE($10, sprint_length_days),
        focus_factor = COALESCE($11, focus_factor), settings = COALESCE($12::jsonb, settings)
      WHERE id = $1 AND owner_id = $2 RETURNING *`,
    [
      ctx.params.id,
      ctx.userId(),
      b.name.trim(),
      key == null ? null : key.trim().toUpperCase(),
      v.str(b.description, 'description'),
      v.str(b.status, 'status'),
      v.date(b.start_date, 'start_date'),
      v.date(b.target_date, 'target_date'),
      v.str(b.methodology, 'methodology'),
      length == null ? null : clamp(length, 3, 42),
      focus == null ? null : clamp(focus, 0.2, 1.0),
      settings == null ? null : JSON.stringify(settings),
    ],
  );
  if (!p) throw notFound();
  return p;
}

export async function deleteProject(ctx) {
  const n = await exec(getPool(), 'DELETE FROM projects WHERE id = $1 AND owner_id = $2', [
    ctx.params.id,
    ctx.userId(),
  ]);
  if (n === 0) throw notFound();
  return { ok: true };
}
