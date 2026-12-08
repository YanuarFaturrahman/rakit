// Undangan anggota proyek.
//
// Alur: pemilik proyek memasukkan email → server membuat token acak (hanya hash-nya disimpan) dan mengirim
// tautan `/undangan?token=...` → penerima masuk/mendaftar dengan email yang SAMA (terverifikasi) lalu menerima
// undangan → ia menjadi kolaborator proyek.
//
// Hak kolaborator: membuka dan mengubah data proyek (tugas, fitur, sprint, waktu, dst.).
// Hanya pemilik yang boleh mengubah pengaturan proyek, menghapus proyek, serta mengelola undangan.

import { getPool, tx, exec, maybe, rows, scalar } from '../db.js';
import { log, projectAccess, projectOwnerOnly } from '../access.js';
import { badRequest, bodyObject, conflict, forbidden, notFound, v } from '../http.js';
import { appUrl, inviteLink, sendInvitation } from '../mail.js';
import { hashToken, newToken, normalizeEmail } from '../security.js';
import { loadUser } from './auth.js';

/** Undangan berlaku selama ini. */
const INVITE_TTL_DAYS = 7;
/** Jeda minimal sebelum undangan ke email yang sama bisa dikirim ulang. */
const RESEND_COOLDOWN_SECS = 30;

const invalid = () =>
  badRequest(
    'Undangan tidak valid, sudah dipakai, atau sudah kedaluwarsa. Minta pemilik proyek mengirim undangan baru.',
  );

// ───────────────────────── Daftar akses ─────────────────────────

/** Siapa saja yang punya akses ke proyek, plus undangan yang masih tertunda (khusus pemilik). */
export async function access(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const project = await projectAccess(db, pid, ctx.userId());
  const isOwner = project.owner_id === ctx.userId();

  const people = await rows(
    db,
    `SELECT u.id AS user_id, u.name, u.email, p.created_at AS joined_at, true AS is_owner
       FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = $1
     UNION ALL
     SELECT u.id AS user_id, u.name, u.email, c.created_at AS joined_at, false AS is_owner
       FROM project_collaborators c JOIN users u ON u.id = c.user_id WHERE c.project_id = $1
     ORDER BY is_owner DESC, name`,
    [pid],
  );

  const invitations = isOwner
    ? await rows(
        db,
        `SELECT i.id, i.email, i.member_id, u.name AS invited_by_name, i.created_at, i.expires_at
           FROM project_invitations i LEFT JOIN users u ON u.id = i.invited_by
          WHERE i.project_id = $1 AND i.accepted_at IS NULL
          ORDER BY i.created_at DESC`,
        [pid],
      )
    : [];

  return { is_owner: isOwner, people, invitations };
}

// ───────────────────────── Mengundang ─────────────────────────

/** Buat undangan baru (menggantikan undangan tertunda untuk email yang sama) lalu kirim emailnya. */
async function issue(ctx, project, inviter, email, memberId) {
  const db = getPool();
  const since = new Date(Date.now() - RESEND_COOLDOWN_SECS * 1000);
  const recent = await scalar(
    db,
    `SELECT EXISTS (SELECT 1 FROM project_invitations
      WHERE project_id = $1 AND email = $2 AND accepted_at IS NULL AND created_at > $3)`,
    [project.id, email, since],
  );
  if (recent) throw badRequest('Undangan untuk email ini baru saja dikirim. Tunggu sebentar lalu coba lagi.');

  const token = newToken();
  const expires = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 3600 * 1000);

  const id = await tx(async (c) => {
    await c.query('DELETE FROM project_invitations WHERE project_id = $1 AND email = $2 AND accepted_at IS NULL', [
      project.id,
      email,
    ]);
    const r = await c.query(
      `INSERT INTO project_invitations (project_id, email, member_id, invited_by, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [project.id, email, memberId, inviter.id, hashToken(token), expires],
    );
    return r.rows[0].id;
  });

  const base = appUrl(ctx.req);
  let emailSent = false;
  try {
    emailSent = await sendInvitation({ base, inviter: inviter.name, project: project.name, to: email, token });
  } catch (e) {
    console.error(`gagal mengirim email undangan ke ${email}:`, e.message);
  }
  return { id, email, link: inviteLink(base, token), email_sent: emailSent };
}

export async function invite(ctx) {
  const db = getPool();
  const pid = ctx.params.id;
  const b = bodyObject(ctx.body);
  const project = await projectOwnerOnly(db, pid, ctx.userId());
  const email = normalizeEmail(b.email);
  const memberId = v.uuid(b.member_id, 'member_id');
  const inviter = await loadUser(db, ctx.userId());

  if (inviter.email.trim().toLowerCase() === email) {
    throw badRequest('Anda pemilik proyek ini, tidak perlu mengundang diri sendiri');
  }

  const already = await scalar(
    db,
    `SELECT EXISTS (SELECT 1 FROM project_collaborators c JOIN users u ON u.id = c.user_id
      WHERE c.project_id = $1 AND lower(u.email) = $2)`,
    [pid, email],
  );
  if (already) throw conflict('Orang ini sudah menjadi anggota proyek');

  if (memberId) {
    const found = await scalar(db, 'SELECT EXISTS (SELECT 1 FROM members WHERE id = $1 AND project_id = $2)', [
      memberId,
      pid,
    ]);
    if (!found) throw badRequest('Anggota tidak ditemukan di proyek ini');
  }

  const result = await issue(ctx, project, inviter, email, memberId);
  await log(db, pid, ctx.userId(), `mengundang ${email} ke proyek`);
  return result;
}

/** Kirim ulang undangan tertunda (token baru; tautan lama hangus). */
export async function resend(ctx) {
  const db = getPool();
  const rec = await maybe(
    db,
    'SELECT project_id, email, member_id FROM project_invitations WHERE id = $1 AND accepted_at IS NULL',
    [ctx.params.id],
  );
  if (!rec) throw notFound();
  const project = await projectOwnerOnly(db, rec.project_id, ctx.userId());
  const inviter = await loadUser(db, ctx.userId());
  return issue(ctx, project, inviter, rec.email, rec.member_id);
}

/** Batalkan undangan yang belum diterima. */
export async function revoke(ctx) {
  const n = await exec(
    getPool(),
    `DELETE FROM project_invitations i USING projects p
      WHERE i.id = $1 AND p.id = i.project_id AND p.owner_id = $2 AND i.accepted_at IS NULL`,
    [ctx.params.id, ctx.userId()],
  );
  if (n === 0) throw notFound();
  return { ok: true };
}

// ───────────────────────── Menerima ─────────────────────────

function cleanToken(raw) {
  const token = typeof raw === 'string' ? raw.trim() : '';
  if (!token || token.length > 128) throw invalid();
  return token;
}

/** Isi undangan untuk halaman penerimaan. Tanpa login: tokennya sendiri adalah rahasia yang dikirim ke email. */
export async function preview(ctx) {
  const token = cleanToken(bodyObject(ctx.body).token);
  const row = await maybe(
    getPool(),
    `SELECT i.email, p.name AS project_name, u.name AS inviter_name
       FROM project_invitations i
       JOIN projects p ON p.id = i.project_id
       LEFT JOIN users u ON u.id = i.invited_by
      WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`,
    [hashToken(token)],
  );
  if (!row) throw invalid();
  return row;
}

export async function accept(ctx) {
  const token = cleanToken(bodyObject(ctx.body).token);
  const me = await loadUser(getPool(), ctx.userId());

  const project = await tx(async (c) => {
    const inv = await maybe(
      c,
      `SELECT id, project_id, email, member_id, invited_by FROM project_invitations
        WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now() FOR UPDATE`,
      [hashToken(token)],
    );
    if (!inv) throw invalid();

    // Undangan hanya untuk pemilik alamat email yang diundang (email akun sudah terverifikasi).
    if (me.email.trim().toLowerCase() !== inv.email) {
      throw forbidden(
        `Undangan ini ditujukan untuk ${inv.email}, sedangkan Anda masuk sebagai ${me.email}. ` +
          'Keluar lalu masuk dengan email yang diundang.',
      );
    }

    const proj = await maybe(c, 'SELECT * FROM projects WHERE id = $1', [inv.project_id]);
    if (!proj) throw notFound();

    if (proj.owner_id !== me.id) {
      await c.query(
        `INSERT INTO project_collaborators (project_id, user_id, added_by)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [proj.id, me.id, inv.invited_by],
      );
    }

    // Hubungkan akun ke anggota proyek: yang dipilih saat mengundang, atau yang emailnya sama.
    if (inv.member_id) {
      await c.query(
        `UPDATE members SET user_id = $1
          WHERE id = $2 AND project_id = $3 AND user_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM members WHERE project_id = $3 AND user_id = $1)`,
        [me.id, inv.member_id, proj.id],
      );
    }
    await c.query(
      `UPDATE members SET user_id = $1
        WHERE id = (SELECT id FROM members
                     WHERE project_id = $2 AND user_id IS NULL AND lower(email) = $3
                     ORDER BY name LIMIT 1)
          AND NOT EXISTS (SELECT 1 FROM members WHERE project_id = $2 AND user_id = $1)`,
      [me.id, proj.id, inv.email],
    );

    await c.query('UPDATE project_invitations SET accepted_at = now() WHERE id = $1', [inv.id]);
    return proj;
  });

  await log(getPool(), project.id, me.id, 'bergabung ke proyek');
  return { project_id: project.id, project_name: project.name };
}

// ───────────────────────── Mengeluarkan / keluar ─────────────────────────

/** Pemilik mengeluarkan seorang kolaborator, atau kolaborator keluar sendiri (`user_id` = dirinya). */
export async function removeCollaborator(ctx) {
  const db = getPool();
  const { id: pid, userId: uid } = ctx.params;
  const me = ctx.userId();
  const project = await projectAccess(db, pid, me);
  if (uid === project.owner_id) throw badRequest('Pemilik proyek tidak bisa dikeluarkan');
  if (project.owner_id !== me && uid !== me) {
    throw forbidden('Hanya pemilik proyek yang dapat mengeluarkan anggota lain');
  }

  await tx(async (c) => {
    const res = await c.query('DELETE FROM project_collaborators WHERE project_id = $1 AND user_id = $2', [
      pid,
      uid,
    ]);
    if (res.rowCount === 0) throw notFound();
    await c.query('UPDATE members SET user_id = NULL WHERE project_id = $1 AND user_id = $2', [pid, uid]);
  });

  await log(db, pid, me, uid === me ? 'keluar dari proyek' : 'mengeluarkan seorang anggota dari proyek');
  return { ok: true };
}
