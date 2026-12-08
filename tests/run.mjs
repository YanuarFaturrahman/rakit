// Uji end-to-end API: daftar → verifikasi email → masuk → proyek → semua fitur → undang & terima anggota.
//
// Jalankan terhadap database UJI (bukan produksi): DATABASE_URL=... JWT_SECRET=... npm test
// Skema harus sudah ada (npm run migrate). Data uji memakai email acak dan dihapus di akhir.
// Email tidak dikirim (SMTP_HOST dikosongkan); tautan ditangkap dari log server.

import '../scripts/loadenv.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { handle } from '../server/app.js';
import { getPool } from '../server/db.js';

process.env.SMTP_HOST = '';
process.env.JWT_SECRET ||= 'rahasia-uji-yang-cukup-panjang-123';
process.env.APP_URL = 'https://rakit.test';

// Tangkap tautan yang biasanya dikirim lewat email.
const links = [];
const origWarn = console.warn;
console.warn = (...a) => {
  const s = a.join(' ');
  const m = /Tautan (verifikasi|undangan) untuk (\S+?)[: ].*?(https?:\/\/\S+)$/.exec(s);
  if (m) links.push({ kind: m[1], to: m[2].replace(/:$/, ''), url: m[3] });
  else origWarn(...a);
};
const lastLink = (kind, to) => [...links].reverse().find((l) => l.kind === kind && l.to === to);
const tokenOf = (url) => new URL(url).searchParams.get('token');

const server = http.createServer((req, res) => void handle(req, res));
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/api`;

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const get = (p, t) => call('GET', p, undefined, t);
const post = (p, b, t) => call('POST', p, b ?? {}, t);
const put = (p, b, t) => call('PUT', p, b, t);
const del = (p, t) => call('DELETE', p, undefined, t);

let passed = 0;
async function step(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.message}`);
    process.exitCode = 1;
    throw e;
  }
}
const expect = (r, status) => assert.equal(r.status, status, `HTTP ${r.status} (diharapkan ${status}): ${JSON.stringify(r.data)}`);

const run = Math.random().toString(36).slice(2, 8);
const A = { name: 'Alya Pemilik', email: `alya.${run}@contoh.test`, password: 'sandi-aman-123' };
const B = { name: 'Bayu Anggota', email: `bayu.${run}@contoh.test`, password: 'sandi-aman-456' };
const C = { name: 'Citra Lain', email: `citra.${run}@contoh.test`, password: 'sandi-aman-789' };

async function signup(u) {
  expect(await post('/auth/register', u), 200);
  const link = lastLink('verifikasi', u.email);
  assert.ok(link, 'tautan verifikasi tidak tercatat');
  assert.ok(link.url.startsWith('https://rakit.test/verifikasi?token='), link.url);
  expect(await post('/auth/verify-email', { token: tokenOf(link.url) }), 200);
  const r = await post('/auth/login', { email: u.email, password: u.password });
  expect(r, 200);
  return r.data.token;
}

let tokenA, tokenB, tokenC, P, ids = {};

try {
  console.log('Kesehatan & autentikasi');
  await step('GET /health', async () => {
    const r = await get('/health');
    expect(r, 200);
    assert.equal(r.data.db, true);
    assert.equal(r.data.jwt_secret_set, true);
  });
  await step('rute tak dikenal → 404, tanpa token → 401, UUID rusak → 404', async () => {
    expect(await get('/tidak-ada'), 404);
    expect(await get('/projects'), 401);
    expect(await get('/projects/bukan-uuid/bundle', 'x.y.z'), 404);
  });
  await step('validasi pendaftaran', async () => {
    assert.equal((await post('/auth/register', { name: '', email: A.email, password: A.password })).data.error, 'Nama wajib diisi');
    assert.equal((await post('/auth/register', { name: 'X', email: 'bukan-email', password: A.password })).data.error, 'Format email tidak valid');
    assert.equal((await post('/auth/register', { name: 'X', email: 'a@b', password: A.password })).data.error, 'Format email tidak valid');
    assert.equal((await post('/auth/register', { name: 'X', email: A.email, password: 'pendek' })).data.error, 'Kata sandi minimal 8 karakter');
  });
  await step('daftar → login ditolak sebelum verifikasi (403 email_not_verified)', async () => {
    expect(await post('/auth/register', A), 200);
    const r = await post('/auth/login', { email: A.email, password: A.password });
    expect(r, 403);
    assert.equal(r.data.code, 'email_not_verified');
    assert.equal((await post('/auth/login', { email: A.email, password: 'salah-salah' })).data.error, 'Email atau kata sandi salah');
  });
  await step('daftar ulang cepat ditolak; kirim ulang verifikasi membalas netral', async () => {
    expect(await post('/auth/register', A), 400);
    const r = await post('/auth/resend-verification', { email: 'tidak-ada@contoh.test' });
    expect(r, 200);
    assert.match(r.data.message, /Jika email itu terdaftar/);
  });
  await step('token verifikasi salah ditolak; token benar berhasil; sekali pakai', async () => {
    expect(await post('/auth/verify-email', { token: 'ngawur' }), 400);
    const tok = tokenOf(lastLink('verifikasi', A.email).url);
    expect(await post('/auth/verify-email', { token: tok }), 200);
    expect(await post('/auth/verify-email', { token: tok }), 400);
  });
  await step('login berhasil, /auth/me, pendaftaran email terverifikasi → 409', async () => {
    const r = await post('/auth/login', { email: A.email.toUpperCase(), password: A.password });
    expect(r, 200);
    assert.equal(r.data.user.password_hash, undefined);
    tokenA = r.data.token;
    const me = await get('/auth/me', tokenA);
    expect(me, 200);
    assert.equal(me.data.email, A.email);
    assert.ok(me.data.email_verified_at);
    expect(await post('/auth/register', A), 409);
  });
  await step('token palsu/kedaluwarsa ditolak', async () => {
    expect(await get('/auth/me', tokenA.slice(0, -2) + 'xx'), 401);
  });

  console.log('Proyek (wizard)');
  await step('POST /projects dengan tim, peran, anggota, fitur', async () => {
    const r = await post(
      '/projects',
      {
        name: 'Aplikasi Kasir',
        key: 'kasir!!x',
        description: 'Uji',
        start_date: '2026-12-07', // Senin
        methodology: 'hybrid',
        sprint_length_days: 14,
        focus_factor: 0.7,
        settings: { ceremonies: { planning: { on: true, time: '10:00', duration: 90 }, retro: { on: false } } },
        teams: [{ name: 'Tim Web', focus: 'Frontend', color: '#112233' }, { name: 'Tim API' }],
        roles: [{ name: 'Developer', kind: 'developer', responsibilities: ['Menulis kode', 'Review "PR"'] }, { name: 'PO', kind: 'product_owner' }],
        members: [
          { name: 'Dewi', email: B.email, team_index: 0, role_index: 0, capacity_hours: 20 },
          { name: 'Eko', team_index: 1, role_index: 1 },
        ],
        features: [
          { title: 'Login', priority: 'high', team_index: 0, points: 5, items: ['Form', 'Validasi'] },
          { title: 'Laporan' },
        ],
      },
      tokenA,
    );
    expect(r, 200);
    P = r.data;
    assert.equal(P.key, 'KASIRX');
    assert.equal(P.start_date, '2026-12-07');
    assert.equal(P.settings.ceremonies.planning.time, '10:00');
  });
  await step('GET /projects menyertakan hitungan dan is_owner', async () => {
    const r = await get('/projects', tokenA);
    expect(r, 200);
    const p = r.data.find((x) => x.id === P.id);
    assert.equal(p.member_count, 2);
    assert.equal(p.feature_total, 2);
    assert.equal(p.is_owner, true);
    assert.equal(typeof p.task_total, 'number');
  });
  await step('GET bundle lengkap + seremoni sprint 1 (planning 10:00, review, tanpa retro)', async () => {
    const r = await get(`/projects/${P.id}/bundle`, tokenA);
    expect(r, 200);
    const b = r.data;
    assert.equal(b.my_role, 'owner');
    assert.equal(b.teams.length, 2);
    assert.equal(b.roles.length, 2);
    assert.deepEqual(b.roles.find((x) => x.name === 'Developer').responsibilities, ['Menulis kode', 'Review "PR"']);
    assert.equal(b.members.length, 2);
    assert.equal(b.features.length, 2);
    assert.equal(b.items.length, 2);
    assert.equal(b.sprints.length, 1);
    assert.equal(b.sprints[0].start_date, '2026-12-07');
    assert.equal(b.sprints[0].end_date, '2026-12-20');
    const kinds = b.events.map((e) => e.kind).sort();
    assert.deepEqual(kinds, ['planning', 'review']);
    const planning = b.events.find((e) => e.kind === 'planning');
    assert.equal(planning.start_time, '10:00:00');
    assert.equal(planning.duration_minutes, 90);
    assert.equal(planning.starts_on, '2026-12-07');
    const review = b.events.find((e) => e.kind === 'review');
    assert.equal(review.starts_on, '2026-12-18'); // akhir sprint jatuh Minggu → mundur ke Jumat
    ids.sprint1 = b.sprints[0].id;
    ids.memberDewi = b.members.find((m) => m.name === 'Dewi').id;
    ids.teamWeb = b.teams[0].id;
    ids.featLogin = b.features.find((f) => f.title === 'Login').id;
    ids.featLaporan = b.features.find((f) => f.title === 'Laporan').id;
    ids.itemForm = b.items.find((i) => i.title === 'Form').id;
    ids.itemValidasi = b.items.find((i) => i.title === 'Validasi').id;
  });
  await step('PUT /projects/:id (pemilik) menyimpan perubahan; field kosong tidak menimpa', async () => {
    const r = await put(`/projects/${P.id}`, { name: 'Aplikasi Kasir v2', key: 'ksr', status: 'active', start_date: '2026-12-07', target_date: '2027-03-01', sprint_length_days: 100, focus_factor: 5 }, tokenA);
    expect(r, 200);
    assert.equal(r.data.name, 'Aplikasi Kasir v2');
    assert.equal(r.data.key, 'KSR');
    assert.equal(r.data.sprint_length_days, 42);
    assert.equal(r.data.focus_factor, 1);
    assert.equal(r.data.description, 'Uji');
    assert.equal(r.data.settings.ceremonies.planning.time, '10:00');
  });

  console.log('Tim, peran, anggota');
  await step('CRUD tim', async () => {
    const t = await post(`/projects/${P.id}/teams`, { name: 'Tim QA', focus: 'Pengujian' }, tokenA);
    expect(t, 200);
    assert.equal(t.data.color, '#6D3AE0');
    const u = await put(`/teams/${t.data.id}`, { name: 'Tim QA 2', color: '#abcdef' }, tokenA);
    expect(u, 200);
    assert.equal(u.data.focus, 'Pengujian');
    assert.equal(u.data.color, '#abcdef');
    expect(await del(`/teams/${t.data.id}`, tokenA), 200);
    expect(await put(`/teams/${t.data.id}`, { name: 'x' }, tokenA), 404);
  });
  await step('CRUD peran', async () => {
    const r = await post(`/projects/${P.id}/roles`, { name: 'Tester', responsibilities: ['Uji'] }, tokenA);
    expect(r, 200);
    const u = await put(`/roles/${r.data.id}`, { name: 'Tester Senior', responsibilities: ['Uji', 'Otomasi'] }, tokenA);
    assert.deepEqual(u.data.responsibilities, ['Uji', 'Otomasi']);
    expect(await del(`/roles/${r.data.id}`, tokenA), 200);
  });
  await step('CRUD anggota + validasi referensi tim lintas proyek', async () => {
    const m = await post(`/projects/${P.id}/members`, { name: 'Fajar', email: 'fajar@contoh.test', team_id: ids.teamWeb, capacity_hours: 500 }, tokenA);
    expect(m, 200);
    assert.equal(m.data.capacity_hours, 80);
    assert.equal(m.data.user_id, null);
    const u = await put(`/members/${m.data.id}`, { name: 'Fajar R', team_id: null, role_id: null }, tokenA);
    expect(u, 200);
    assert.equal(u.data.team_id, null);
    assert.equal(u.data.email, 'fajar@contoh.test');
    expect(await post(`/projects/${P.id}/members`, { name: 'Z', team_id: '00000000-0000-4000-8000-000000000000' }, tokenA), 400);
    expect(await del(`/members/${m.data.id}`, tokenA), 200);
  });

  console.log('Fitur & checklist');
  await step('centang checklist → status fitur dihitung otomatis', async () => {
    let r = await put(`/items/${ids.itemForm}`, { done: true }, tokenA);
    expect(r, 200);
    assert.ok(r.data.done_at);
    let b = (await get(`/projects/${P.id}/bundle`, tokenA)).data;
    assert.equal(b.features.find((f) => f.id === ids.featLogin).status, 'in_progress');
    r = await put(`/items/${ids.itemValidasi}`, { done: true }, tokenA);
    b = (await get(`/projects/${P.id}/bundle`, tokenA)).data;
    const f = b.features.find((x) => x.id === ids.featLogin);
    assert.equal(f.status, 'done');
    assert.ok(f.completed_at);
    r = await put(`/items/${ids.itemValidasi}`, { done: false }, tokenA);
    b = (await get(`/projects/${P.id}/bundle`, tokenA)).data;
    assert.equal(b.features.find((x) => x.id === ids.featLogin).status, 'in_progress');
  });
  await step('tambah/hapus item; fitur tanpa item bisa ditandai selesai manual', async () => {
    const it = await post(`/features/${ids.featLaporan}/items`, { title: ' Unduh PDF ' }, tokenA);
    expect(it, 200);
    assert.equal(it.data.title, 'Unduh PDF');
    expect(await post(`/features/${ids.featLaporan}/items`, { title: '  ' }, tokenA), 400);
    expect(await del(`/items/${it.data.id}`, tokenA), 200);
    const f = await put(`/features/${ids.featLaporan}`, { title: 'Laporan', status: 'done', due_date: '2026-12-31', start_date: '2026-12-01' }, tokenA);
    expect(f, 200);
    assert.equal(f.data.status, 'done');
    assert.equal(f.data.due_date, '2026-12-31');
    expect(await put(`/features/${ids.featLaporan}`, { title: 'L', start_date: '2026-12-10', due_date: '2026-12-01' }, tokenA), 400);
  });
  await step('buat fitur baru & tandai selesai mencentang semua item', async () => {
    const f = await post(`/projects/${P.id}/features`, { title: 'Pembayaran', points: -3, priority: 'critical' }, tokenA);
    expect(f, 200);
    assert.equal(f.data.points, 0);
    await post(`/features/${f.data.id}/items`, { title: 'QRIS' }, tokenA);
    await post(`/features/${f.data.id}/items`, { title: 'Tunai' }, tokenA);
    await put(`/features/${f.data.id}`, { title: 'Pembayaran', status: 'done' }, tokenA);
    const b = (await get(`/projects/${P.id}/bundle`, tokenA)).data;
    assert.ok(b.items.filter((i) => i.feature_id === f.data.id).every((i) => i.done));
    expect(await del(`/features/${f.data.id}`, tokenA), 200);
  });

  console.log('Sprint & tugas');
  await step('buat tugas (backlog, sprint, selesai langsung)', async () => {
    const t1 = await post(`/projects/${P.id}/tasks`, { title: 'Buat halaman login', feature_id: ids.featLogin, sprint_id: ids.sprint1, assignee_id: ids.memberDewi, points: 5, estimate_minutes: 120, due_date: '2026-12-15', priority: 'high' }, tokenA);
    expect(t1, 200);
    assert.equal(t1.data.status, 'backlog');
    assert.equal(t1.data.started_at, null);
    assert.equal(t1.data.due_date, '2026-12-15');
    ids.t1 = t1.data.id;
    const t2 = await post(`/projects/${P.id}/tasks`, { title: 'Riset UI', sprint_id: ids.sprint1, points: 3, status: 'done' }, tokenA);
    expect(t2, 200);
    assert.ok(t2.data.completed_at);
    ids.t2 = t2.data.id;
    const t3 = await post(`/projects/${P.id}/tasks`, { title: 'Tugas sisa', sprint_id: ids.sprint1, points: 2 }, tokenA);
    ids.t3 = t3.data.id;
    expect(await post(`/projects/${P.id}/tasks`, { title: 'Bad', feature_id: '00000000-0000-4000-8000-000000000000' }, tokenA), 400);
    expect(await post(`/projects/${P.id}/tasks`, { title: '' }, tokenA), 400);
  });
  await step('mulai sprint: backlog → todo, poin komitmen dihitung; sprint kedua tidak bisa dimulai', async () => {
    const s = await post(`/sprints/${ids.sprint1}/start`, {}, tokenA);
    expect(s, 200);
    assert.equal(s.data.status, 'active');
    assert.equal(s.data.committed_points, 10);
    const sp2 = await post(`/projects/${P.id}/sprints`, { goal: 'Tujuan' }, tokenA);
    expect(sp2, 200);
    assert.equal(sp2.data.name, 'Sprint 2');
    assert.equal(sp2.data.number, 2);
    assert.equal(sp2.data.start_date, '2026-12-21');
    assert.equal(sp2.data.end_date, '2027-01-31'); // panjang sprint proyek sudah diubah jadi 42 hari
    ids.sprint2 = sp2.data.id;
    expect(await post(`/sprints/${ids.sprint2}/start`, {}, tokenA), 409);
    const b = (await get(`/projects/${P.id}/bundle`, tokenA)).data;
    assert.equal(b.tasks.find((t) => t.id === ids.t1).status, 'todo');
    assert.equal(b.events.filter((e) => e.sprint_id === ids.sprint2).length, 2); // planning, review (retro dimatikan di pengaturan)
  });
  await step('pindah tugas di board & ubah tugas', async () => {
    let r = await post(`/tasks/${ids.t1}/move`, { status: 'in_progress', position: 2.5 }, tokenA);
    expect(r, 200);
    assert.ok(r.data.started_at);
    assert.equal(r.data.position, 2.5);
    r = await post(`/tasks/${ids.t1}/move`, { status: 'done' }, tokenA);
    assert.ok(r.data.completed_at);
    assert.equal(r.data.position, 2.5);
    r = await put(`/tasks/${ids.t1}`, { title: 'Halaman login (revisi)', feature_id: ids.featLogin, sprint_id: ids.sprint1, assignee_id: null, due_date: null, blocked: true, blocked_reason: 'Menunggu desain' }, tokenA);
    expect(r, 200);
    assert.equal(r.data.blocked, true);
    assert.equal(r.data.assignee_id, null);
    assert.equal(r.data.status, 'done');
    assert.equal(r.data.points, 5);
    expect(await post(`/tasks/${ids.t1}/move`, { status: '' }, tokenA), 400);
  });
  await step('selesaikan sprint: tugas belum selesai pindah ke sprint berikutnya', async () => {
    expect(await post(`/sprints/${ids.sprint1}/complete`, { move_to: ids.sprint1 }, tokenA), 400);
    const r = await post(`/sprints/${ids.sprint1}/complete`, { move_to: ids.sprint2 }, tokenA);
    expect(r, 200);
    assert.equal(r.data.status, 'completed');
    assert.equal(r.data.completed_points, 8);
    const b = (await get(`/projects/${P.id}/bundle`, tokenA)).data;
    const t3 = b.tasks.find((t) => t.id === ids.t3);
    assert.equal(t3.sprint_id, ids.sprint2);
    assert.equal(t3.status, 'backlog');
    expect(await post(`/sprints/${ids.sprint1}/complete`, {}, tokenA), 400);
  });
  await step('ubah & hapus sprint, hapus tugas', async () => {
    const u = await put(`/sprints/${ids.sprint2}`, { name: 'Sprint 2 — rilis', goal: 'Rilis beta' }, tokenA);
    expect(u, 200);
    assert.equal(u.data.goal, 'Rilis beta');
    expect(await put(`/sprints/${ids.sprint2}`, { start_date: '2027-02-01', end_date: '2027-01-01' }, tokenA), 400);
    expect(await del(`/tasks/${ids.t2}`, tokenA), 200);
  });

  console.log('Waktu, agenda, retro, aktivitas');
  await step('catat waktu manual + daftar dengan rentang tanggal', async () => {
    const r = await post(`/projects/${P.id}/time`, { task_id: ids.t1, member_id: ids.memberDewi, work_date: '2026-12-09', minutes: 90, note: 'Pair programming' }, tokenA);
    expect(r, 200);
    assert.equal(r.data.work_date, '2026-12-09');
    expect(await post(`/projects/${P.id}/time`, { work_date: '2026-12-09', minutes: 0 }, tokenA), 400);
    expect(await post(`/projects/${P.id}/time`, { work_date: '2026-12-09', minutes: 2000 }, tokenA), 400);
    const l = await get(`/projects/${P.id}/time?from=2026-12-08&to=2026-12-10`, tokenA);
    expect(l, 200);
    assert.equal(l.data.length, 1);
    assert.equal(l.data[0].task_title, 'Halaman login (revisi)');
    assert.equal(l.data[0].project_name, 'Aplikasi Kasir v2');
    assert.equal((await get(`/projects/${P.id}/time?from=2026-12-11`, tokenA)).data.length, 0);
    assert.equal((await get(`/projects/${P.id}/time`, tokenA)).data.length, 1);
    expect(await del(`/time/${r.data.id}`, tokenA), 200);
  });
  await step('timer: mulai, berjalan, mulai lagi menghentikan yang lama, berhenti', async () => {
    assert.equal((await get('/timer', tokenA)).data, null);
    const s1 = await post(`/projects/${P.id}/timer/start`, { task_id: ids.t3, member_id: null, work_date: '2026-12-09' }, tokenA);
    expect(s1, 200);
    assert.ok(s1.data.timer_started_at);
    const run1 = await get('/timer', tokenA);
    assert.equal(run1.data.id, s1.data.id);
    assert.equal(run1.data.task_title, 'Tugas sisa');
    const s2 = await post(`/projects/${P.id}/timer/start`, { work_date: '2026-12-09' }, tokenA);
    expect(s2, 200);
    const stopped = await post('/timer/stop', {}, tokenA);
    expect(stopped, 200);
    assert.equal(stopped.data.id, s2.data.id);
    assert.equal(stopped.data.timer_started_at, null);
    assert.ok(stopped.data.minutes >= 1);
    assert.equal((await post('/timer/stop', {}, tokenA)).data, null);
    const l = (await get(`/projects/${P.id}/time`, tokenA)).data;
    assert.equal(l.length, 2);
    assert.ok(l.every((x) => x.minutes >= 1 && x.timer_started_at === null));
  });
  await step('agenda: buat, ubah (jam HH:MM), hapus, jam rusak ditolak', async () => {
    const e = await post(`/projects/${P.id}/events`, { title: 'Demo klien', kind: 'meeting', starts_on: '2026-12-22', start_time: '13:30', duration_minutes: 45, sprint_id: ids.sprint2, notes: 'Zoom' }, tokenA);
    expect(e, 200);
    assert.equal(e.data.start_time, '13:30:00');
    const u = await put(`/events/${e.data.id}`, { title: 'Demo klien 2', starts_on: '2026-12-23', start_time: '14:00', sprint_id: null }, tokenA);
    expect(u, 200);
    assert.equal(u.data.duration_minutes, 45);
    assert.equal(u.data.notes, 'Zoom');
    assert.equal(u.data.sprint_id, null);
    expect(await post(`/projects/${P.id}/events`, { title: 'X', starts_on: '2026-12-22', start_time: '25:99' }, tokenA), 400);
    expect(await del(`/events/${e.data.id}`, tokenA), 200);
  });
  await step('retro: tambah, pilih per sprint, vote, selesai, hapus', async () => {
    const r = await post(`/projects/${P.id}/retro`, { sprint_id: ids.sprint1, kind: 'improve', body: 'Perbaiki estimasi' }, tokenA);
    expect(r, 200);
    expect(await post(`/projects/${P.id}/retro`, { sprint_id: ids.sprint1, kind: 'ngawur', body: 'x' }, tokenA), 400);
    expect(await post(`/projects/${P.id}/retro`, { kind: 'action', body: 'x' }, tokenA), 400);
    const v1 = await post(`/retro/${r.data.id}/vote`, {}, tokenA);
    assert.equal(v1.data.votes, 1);
    const u = await put(`/retro/${r.data.id}`, { done: true }, tokenA);
    assert.equal(u.data.done, true);
    assert.equal(u.data.body, 'Perbaiki estimasi');
    assert.equal((await get(`/projects/${P.id}/retro?sprint_id=${ids.sprint1}`, tokenA)).data.length, 1);
    assert.equal((await get(`/projects/${P.id}/retro?sprint_id=${ids.sprint2}`, tokenA)).data.length, 0);
    assert.equal((await get(`/projects/${P.id}/retro`, tokenA)).data.length, 1);
    expect(await del(`/retro/${r.data.id}`, tokenA), 200);
  });
  await step('aktivitas tercatat', async () => {
    const a = await get(`/projects/${P.id}/activity`, tokenA);
    expect(a, 200);
    assert.ok(a.data.length >= 3);
    assert.equal(a.data[0].actor, A.name);
    assert.ok(a.data.some((x) => x.text.includes('membuat proyek')));
  });

  console.log('Undang anggota & hak akses');
  await step('pemilik mengundang (email tidak terkirim → tautan tersedia), validasi', async () => {
    expect(await post(`/projects/${P.id}/invitations`, { email: 'bukan-email' }, tokenA), 400);
    const self = await post(`/projects/${P.id}/invitations`, { email: A.email }, tokenA);
    expect(self, 400);
    expect(await post(`/projects/${P.id}/invitations`, { email: B.email, member_id: '00000000-0000-4000-8000-000000000000' }, tokenA), 400);
    const r = await post(`/projects/${P.id}/invitations`, { email: B.email.toUpperCase(), member_id: ids.memberDewi }, tokenA);
    expect(r, 200);
    assert.equal(r.data.email, B.email);
    assert.equal(r.data.email_sent, false);
    assert.ok(r.data.link.startsWith('https://rakit.test/undangan?token='));
    ids.inviteId = r.data.id;
    ids.inviteLink = r.data.link;
    // undangan ulang segera → ditahan (cooldown), kirim-ulang juga
    expect(await post(`/projects/${P.id}/invitations`, { email: B.email }, tokenA), 400);
    expect(await post(`/invitations/${ids.inviteId}/resend`, {}, tokenA), 400);
  });
  await step('pratinjau undangan (tanpa login); token ngawur ditolak', async () => {
    const r = await post('/invites/preview', { token: tokenOf(ids.inviteLink) });
    expect(r, 200);
    assert.deepEqual(r.data, { email: B.email, project_name: 'Aplikasi Kasir v2', inviter_name: A.name });
    expect(await post('/invites/preview', { token: 'ngawur' }), 400);
  });
  await step('penerima mendaftar + verifikasi, akun lain tidak bisa menerima (403)', async () => {
    tokenB = await signup(B);
    tokenC = await signup(C);
    const r = await post('/invites/accept', { token: tokenOf(ids.inviteLink) }, tokenC);
    expect(r, 403);
    assert.match(r.data.error, new RegExp(`ditujukan untuk ${B.email}`));
    expect(await post('/invites/accept', { token: tokenOf(ids.inviteLink) }), 401);
  });
  await step('sebelum diterima, Bayu tidak punya akses', async () => {
    expect(await get(`/projects/${P.id}/bundle`, tokenB), 404);
    assert.equal((await get('/projects', tokenB)).data.length, 0);
  });
  await step('Bayu menerima undangan → proyek muncul "dibagikan", akun terhubung ke anggota', async () => {
    const r = await post('/invites/accept', { token: tokenOf(ids.inviteLink) }, tokenB);
    expect(r, 200);
    assert.equal(r.data.project_id, P.id);
    const list = (await get('/projects', tokenB)).data;
    assert.equal(list.length, 1);
    assert.equal(list[0].is_owner, false);
    const b = (await get(`/projects/${P.id}/bundle`, tokenB)).data;
    assert.equal(b.my_role, 'member');
    const dewi = b.members.find((m) => m.id === ids.memberDewi);
    const me = (await get('/auth/me', tokenB)).data;
    assert.equal(dewi.user_id, me.id);
    ids.userB = me.id;
    // token sekali pakai
    expect(await post('/invites/accept', { token: tokenOf(ids.inviteLink) }, tokenB), 400);
    expect(await post('/invites/preview', { token: tokenOf(ids.inviteLink) }), 400);
  });
  await step('kolaborator boleh mengubah data, tapi bukan pengaturan/hapus/undangan', async () => {
    const t = await post(`/projects/${P.id}/tasks`, { title: 'Tugas dari Bayu', sprint_id: ids.sprint2 }, tokenB);
    expect(t, 200);
    expect(await post(`/tasks/${t.data.id}/move`, { status: 'todo' }, tokenA), 200);
    expect(await put(`/projects/${P.id}`, { name: 'Dibajak' }, tokenB), 404);
    expect(await del(`/projects/${P.id}`, tokenB), 404);
    expect(await post(`/projects/${P.id}/invitations`, { email: C.email }, tokenB), 403);
    expect(await del(`/invitations/${ids.inviteId}`, tokenB), 404);
    expect(await del(`/projects/${P.id}/collaborators/${(await get('/auth/me', tokenA)).data.id}`, tokenB), 400);
    // timer dan waktu atas nama Bayu
    const tm = await post(`/projects/${P.id}/time`, { work_date: '2026-12-10', minutes: 30, member_id: ids.memberDewi }, tokenB);
    expect(tm, 200);
    assert.equal(tm.data.user_id, ids.userB);
  });
  await step('Carol (bukan anggota) tidak bisa menyentuh data proyek', async () => {
    expect(await get(`/projects/${P.id}/bundle`, tokenC), 404);
    expect(await get(`/projects/${P.id}/access`, tokenC), 404);
    expect(await post(`/tasks/${ids.t1}/move`, { status: 'todo' }, tokenC), 404);
    expect(await put(`/members/${ids.memberDewi}`, { name: 'x' }, tokenC), 404);
    expect(await del(`/features/${ids.featLogin}`, tokenC), 404);
  });
  await step('daftar akses: pemilik melihat orang + undangan; anggota hanya orang', async () => {
    const r = await get(`/projects/${P.id}/access`, tokenA);
    expect(r, 200);
    assert.equal(r.data.is_owner, true);
    assert.equal(r.data.people.length, 2);
    assert.equal(r.data.people[0].is_owner, true);
    assert.equal(r.data.people[1].email, B.email);
    assert.equal(r.data.invitations.length, 0);
    // undang Carol, lalu lihat undangan tertunda, batalkan
    const inv = await post(`/projects/${P.id}/invitations`, { email: C.email }, tokenA);
    expect(inv, 200);
    const r2 = (await get(`/projects/${P.id}/access`, tokenA)).data;
    assert.equal(r2.invitations.length, 1);
    assert.equal(r2.invitations[0].email, C.email);
    assert.equal(r2.invitations[0].invited_by_name, A.name);
    const rb = (await get(`/projects/${P.id}/access`, tokenB)).data;
    assert.equal(rb.is_owner, false);
    assert.deepEqual(rb.invitations, []);
    expect(await del(`/invitations/${inv.data.id}`, tokenA), 200);
    expect(await del(`/invitations/${inv.data.id}`, tokenA), 404);
    expect(await post(`/invitations/${inv.data.id}/resend`, {}, tokenA), 404);
    // sudah anggota → 409
    expect(await post(`/projects/${P.id}/invitations`, { email: B.email }, tokenA), 409);
  });
  await step('kirim ulang undangan membuat token baru dan membatalkan tautan lama', async () => {
    await new Promise((r) => setTimeout(r, 0));
    // lewati cooldown 30 dtk dengan memundurkan created_at
    const inv = await post(`/projects/${P.id}/invitations`, { email: C.email }, tokenA);
    expect(inv, 200);
    await getPool().query("UPDATE project_invitations SET created_at = now() - interval '2 minutes' WHERE id = $1", [inv.data.id]);
    const again = await post(`/invitations/${inv.data.id}/resend`, {}, tokenA);
    expect(again, 200);
    assert.notEqual(again.data.link, inv.data.link);
    expect(await post('/invites/preview', { token: tokenOf(inv.data.link) }), 400);
    expect(await post('/invites/preview', { token: tokenOf(again.data.link) }), 200);
    // kedaluwarsa
    await getPool().query("UPDATE project_invitations SET expires_at = now() - interval '1 minute' WHERE id = $1", [again.data.id]);
    expect(await post('/invites/accept', { token: tokenOf(again.data.link) }, tokenC), 400);
    ids.invC = again.data.id;
  });
  await step('Bayu keluar sendiri; pemilik bisa mengeluarkan; akses hilang', async () => {
    const meA = (await get('/auth/me', tokenA)).data.id;
    // pemilik mengeluarkan Bayu
    expect(await del(`/projects/${P.id}/collaborators/${ids.userB}`, tokenA), 200);
    expect(await get(`/projects/${P.id}/bundle`, tokenB), 404);
    const b = (await get(`/projects/${P.id}/bundle`, tokenA)).data;
    assert.equal(b.members.find((m) => m.id === ids.memberDewi).user_id, null);
    expect(await del(`/projects/${P.id}/collaborators/${ids.userB}`, tokenA), 404);
    expect(await del(`/projects/${P.id}/collaborators/${meA}`, tokenA), 400);
    // undang lagi lewat email anggota yang sama → tersambung otomatis lewat email (tanpa member_id)
    await getPool().query("UPDATE project_invitations SET created_at = now() - interval '2 minutes' WHERE project_id = $1", [P.id]);
    const inv = await post(`/projects/${P.id}/invitations`, { email: B.email }, tokenA);
    expect(inv, 200);
    expect(await post('/invites/accept', { token: tokenOf(inv.data.link) }, tokenB), 200);
    assert.equal((await get(`/projects/${P.id}/bundle`, tokenB)).data.members.find((m) => m.id === ids.memberDewi).user_id, ids.userB);
    // keluar sendiri
    expect(await del(`/projects/${P.id}/collaborators/${ids.userB}`, tokenB), 200);
    expect(await get(`/projects/${P.id}/bundle`, tokenB), 404);
  });
  await step('hapus proyek oleh pemilik (cascade)', async () => {
    expect(await del(`/projects/${P.id}`, tokenA), 200);
    expect(await get(`/projects/${P.id}/bundle`, tokenA), 404);
    assert.equal((await get('/projects', tokenA)).data.length, 0);
  });
} finally {
  // Bersihkan data uji.
  try {
    await getPool().query('DELETE FROM users WHERE email = ANY($1)', [[A.email, B.email, C.email]]);
  } catch (e) {
    console.log('pembersihan gagal:', e.message);
  }
  server.close();
  await getPool().end?.();
  console.log(process.exitCode ? `\nGAGAL (lulus ${passed} langkah sebelum galat)` : `\nSEMUA ${passed} LANGKAH LULUS`);
  process.exit(process.exitCode ?? 0);
}
