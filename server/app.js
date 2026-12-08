// Router API + penanganan permintaan. Dipakai oleh api/index.js (Vercel) dan tests/ (server lokal).

import { getPool, mapDbError } from './db.js';
import { AppError, isUuid, notFound } from './http.js';
import { appUrl, smtpConfigured } from './mail.js';
import { userIdFromRequest } from './security.js';
import * as auth from './handlers/auth.js';
import * as inv from './handlers/invitations.js';
import * as projects from './handlers/projects.js';
import * as planning from './handlers/planning.js';
import * as tracking from './handlers/tracking.js';

async function health(ctx) {
  let db = false;
  let dbError;
  try {
    await getPool().query('SELECT 1');
    db = true;
  } catch (e) {
    dbError = e?.code || e?.message?.slice(0, 80) || 'error';
  }
  return {
    ok: db,
    db,
    ...(dbError ? { db_error: dbError } : {}),
    jwt_secret_set: (process.env.JWT_SECRET || '').length >= 16,
    smtp_configured: smtpConfigured(),
    app_url: appUrl(ctx.req),
  };
}

// [metode, pola, handler, publik?]  — `:nama` menangkap satu segmen; semua parameter berupa UUID.
const ROUTES = [
  ['GET', '/health', health, true],
  // autentikasi
  ['POST', '/auth/register', auth.register, true],
  ['POST', '/auth/login', auth.login, true],
  ['POST', '/auth/verify-email', auth.verifyEmail, true],
  ['POST', '/auth/resend-verification', auth.resendVerification, true],
  ['GET', '/auth/me', auth.me],
  // proyek
  ['GET', '/projects', projects.listProjects],
  ['POST', '/projects', projects.createProject],
  ['PUT', '/projects/:id', projects.updateProject],
  ['DELETE', '/projects/:id', projects.deleteProject],
  ['GET', '/projects/:id/bundle', projects.bundle],
  // akses dan undangan anggota
  ['GET', '/projects/:id/access', inv.access],
  ['POST', '/projects/:id/invitations', inv.invite],
  ['DELETE', '/projects/:id/collaborators/:userId', inv.removeCollaborator],
  ['POST', '/invites/preview', inv.preview, true],
  ['POST', '/invites/accept', inv.accept],
  ['DELETE', '/invitations/:id', inv.revoke],
  ['POST', '/invitations/:id/resend', inv.resend],
  // tim, peran, anggota
  ['POST', '/projects/:id/teams', planning.createTeam],
  ['PUT', '/teams/:id', planning.updateTeam],
  ['DELETE', '/teams/:id', planning.deleteTeam],
  ['POST', '/projects/:id/roles', planning.createRole],
  ['PUT', '/roles/:id', planning.updateRole],
  ['DELETE', '/roles/:id', planning.deleteRole],
  ['POST', '/projects/:id/members', planning.createMember],
  ['PUT', '/members/:id', planning.updateMember],
  ['DELETE', '/members/:id', planning.deleteMember],
  // fitur dan checklist
  ['POST', '/projects/:id/features', planning.createFeature],
  ['PUT', '/features/:id', planning.updateFeature],
  ['DELETE', '/features/:id', planning.deleteFeature],
  ['POST', '/features/:id/items', planning.createItem],
  ['PUT', '/items/:id', planning.updateItem],
  ['DELETE', '/items/:id', planning.deleteItem],
  // sprint
  ['POST', '/projects/:id/sprints', planning.createSprint],
  ['PUT', '/sprints/:id', planning.updateSprint],
  ['DELETE', '/sprints/:id', planning.deleteSprint],
  ['POST', '/sprints/:id/start', planning.startSprint],
  ['POST', '/sprints/:id/complete', planning.completeSprint],
  // tugas
  ['POST', '/projects/:id/tasks', planning.createTask],
  ['PUT', '/tasks/:id', planning.updateTask],
  ['POST', '/tasks/:id/move', planning.moveTask],
  ['DELETE', '/tasks/:id', planning.deleteTask],
  // waktu
  ['GET', '/projects/:id/time', tracking.listTime],
  ['POST', '/projects/:id/time', tracking.logTime],
  ['DELETE', '/time/:id', tracking.deleteTime],
  ['POST', '/projects/:id/timer/start', tracking.startTimer],
  ['POST', '/timer/stop', tracking.stopTimer],
  ['GET', '/timer', tracking.runningTimer],
  // agenda
  ['POST', '/projects/:id/events', tracking.createEvent],
  ['PUT', '/events/:id', tracking.updateEvent],
  ['DELETE', '/events/:id', tracking.deleteEvent],
  // retrospektif
  ['GET', '/projects/:id/retro', tracking.listRetro],
  ['POST', '/projects/:id/retro', tracking.createRetro],
  ['PUT', '/retro/:id', tracking.updateRetro],
  ['DELETE', '/retro/:id', tracking.deleteRetro],
  ['POST', '/retro/:id/vote', tracking.voteRetro],
  // aktivitas
  ['GET', '/projects/:id/activity', tracking.listActivity],
].map(([method, pattern, handler, isPublic]) => ({
  method,
  segments: pattern.split('/').filter(Boolean),
  handler,
  isPublic: !!isPublic,
}));

function match(method, segs) {
  let pathMatched = false;
  for (const r of ROUTES) {
    if (r.segments.length !== segs.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < segs.length; i++) {
      const pat = r.segments[i];
      if (pat.startsWith(':')) {
        if (!isUuid(segs[i])) {
          ok = false;
          break;
        }
        params[pat.slice(1)] = segs[i].toLowerCase();
      } else if (pat !== segs[i]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    pathMatched = true;
    if (r.method === method) return { route: r, params };
  }
  return { route: null, pathMatched };
}

const MAX_BODY = 1024 * 1024;

async function readBody(req) {
  let raw;
  try {
    // Di Vercel, `req.body` sudah diurai (objek, string, atau Buffer).
    raw = req.body;
  } catch {
    throw new AppError(400, 'Isi permintaan bukan JSON yang valid');
  }
  if (raw === undefined) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new AppError(413, 'Isi permintaan terlalu besar');
      chunks.push(chunk);
    }
    raw = Buffer.concat(chunks);
  }
  if (Buffer.isBuffer(raw)) raw = raw.toString('utf8');
  if (typeof raw === 'string') {
    if (raw.trim() === '') return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      throw new AppError(400, 'Isi permintaan bukan JSON yang valid');
    }
  }
  return raw;
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export async function handle(req, res) {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    let path = url.pathname;
    if (path === '/api' || path.startsWith('/api/')) path = path.slice(4);
    const segs = path.split('/').filter(Boolean);

    const found = match(req.method || 'GET', segs);
    if (!found.route) {
      if (found.pathMatched) throw new AppError(405, 'Metode tidak didukung');
      throw notFound();
    }

    let uid;
    const ctx = {
      req,
      params: found.params,
      query: Object.fromEntries(url.searchParams),
      body: undefined,
      userId: () => (uid ??= userIdFromRequest(req)),
    };
    if (!found.route.isPublic) ctx.userId(); // tolak 401 sebelum membaca body
    if (req.method !== 'GET' && req.method !== 'HEAD') ctx.body = await readBody(req);

    const result = await found.route.handler(ctx);
    send(res, 200, result === undefined ? null : result);
  } catch (e) {
    const mapped = mapDbError(e);
    if (mapped) return send(res, mapped.status, errorBody(mapped));
    if (e instanceof AppError) return send(res, e.status, errorBody(e));
    console.error('kesalahan tak terduga:', e);
    send(res, 500, { error: 'Terjadi kesalahan pada server' });
  }
}

function errorBody(e) {
  return e.code ? { error: e.message, code: e.code } : { error: e.message };
}
