import type {
  Bundle,
  Column,
  Feature,
  FeatureItem,
  Member,
  Priority,
  Project,
  Settings,
  Sprint,
  Task,
} from './types';

// ───────── tanggal (semua tanggal berupa string "YYYY-MM-DD" di zona waktu lokal) ─────────

const pad = (n: number) => String(n).padStart(2, '0');
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const parseDate = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s: string, n: number) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
/** Selisih hari b − a. */
export const diffDays = (a: string, b: string) =>
  Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
/** Tanggal lokal dari timestamp ISO (UTC) milik server. */
export const localDate = (ts: string) => iso(new Date(ts));

// ───────── kode singkat proyek ─────────

/** Kata umum yang tidak berguna untuk singkatan ("Aplikasi Kasir" → cukup "Kasir"). */
const KEY_SKIP = new Set([
  'aplikasi', 'app', 'sistem', 'website', 'web', 'proyek', 'project',
  'dan', 'untuk', 'di', 'ke', 'dari', 'yang', 'the', 'of', 'for', 'and', 'a', 'an',
]);
const noVowels = (w: string) => w.replace(/[AEIOU]/g, '');

/**
 * Membuat kode singkat 2–6 karakter (huruf besar) dari nama proyek.
 * - 1 kata        : huruf pertama + konsonan berikutnya  → "Kasir" = KSR, "Rakit" = RKT
 * - 2 kata        : 2 huruf dari kata pertama + inisial kata kedua → "Kasir Warung" = KSW
 * - 3 kata atau + : inisial tiap kata (maks. 6)           → "Portal Informasi Kampus" = PIK
 */
export function makeProjectKey(name: string): string {
  const clean = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const all = clean.split(/[^A-Z0-9]+/).filter(Boolean);
  const base = all.filter((w) => !/^\d+$/.test(w)); // angka murni diabaikan bila ada kata lain
  const pool = base.length ? base : all;
  const words = pool.filter((w) => !KEY_SKIP.has(w.toLowerCase()));
  const use = words.length ? words : pool;
  if (use.length === 0) return '';

  if (use.length === 1) {
    const w = use[0];
    if (w.length <= 3) return w;
    const skeleton = w[0] + noVowels(w.slice(1));
    return (skeleton.length >= 3 ? skeleton : w).slice(0, 3);
  }
  if (use.length === 2) {
    const extra = noVowels(use[0].slice(1))[0];
    return extra ? use[0][0] + extra + use[1][0] : use[0][0] + use[1][0];
  }
  return use.map((w) => w[0]).join('').slice(0, 6);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export function fmtDate(s?: string | null, withYear = false) {
  if (!s) return '—';
  const d = parseDate(s);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return withYear || d.getFullYear() !== new Date().getFullYear() ? `${base} ${d.getFullYear()}` : base;
}
export const fmtDay = (s: string) => {
  const d = parseDate(s);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
export const dayName = (s: string) => DAYS[parseDate(s).getDay()];
export const monthName = (s: string) => MONTHS[parseDate(s).getMonth()];
export const isWeekend = (s: string) => [0, 6].includes(parseDate(s).getDay());

export function startOfWeek(s: string) {
  const d = parseDate(s);
  const shift = (d.getDay() + 6) % 7; // Senin = 0
  d.setDate(d.getDate() - shift);
  return iso(d);
}

export function relativeDays(s: string | null, now = today()) {
  if (!s) return '';
  const n = diffDays(now, s);
  if (n === 0) return 'hari ini';
  if (n === 1) return 'besok';
  if (n === -1) return 'kemarin';
  return n > 0 ? `${n} hari lagi` : `terlambat ${-n} hari`;
}

export function timeAgo(ts: string) {
  const sec = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (sec < 60) return 'baru saja';
  if (sec < 3600) return `${Math.floor(sec / 60)} mnt lalu`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} jam lalu`;
  if (sec < 86400 * 7) return `${Math.floor(sec / 86400)} hari lalu`;
  return fmtDate(localDate(ts));
}

// ───────── durasi ─────────

export function fmtMinutes(m: number) {
  if (m <= 0) return '0m';
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  return r ? `${h}j ${r}m` : `${h}j`;
}
export const fmtHours = (minutes: number) =>
  `${(minutes / 60).toLocaleString('id-ID', { maximumFractionDigits: 1 })} j`;
export const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};

// ───────── pengaturan & kolom ─────────

export const DEFAULT_COLUMNS: Column[] = [
  { key: 'todo', label: 'Akan dikerjakan', wip: 0 },
  { key: 'doing', label: 'Dikerjakan', wip: 4 },
  { key: 'review', label: 'Review', wip: 3 },
  { key: 'testing', label: 'Pengujian', wip: 3 },
  { key: 'done', label: 'Selesai', wip: 0 },
];

export const DEFAULT_DOD = [
  'Kode sudah di-review oleh minimal satu rekan',
  'Tes otomatis lulus',
  'Kriteria penerimaan terpenuhi',
  'Sudah dicoba di lingkungan staging',
];

export function getSettings(p: Pick<Project, 'settings'>): Settings {
  const s = p.settings ?? {};
  return {
    columns: s.columns && s.columns.length >= 2 ? s.columns : DEFAULT_COLUMNS,
    dod: s.dod ?? DEFAULT_DOD,
    ceremonies: {
      daily: { on: true, time: '09:30', duration: 15, ...s.ceremonies?.daily },
      planning: { on: true, time: '09:00', duration: 120, ...s.ceremonies?.planning },
      review: { on: true, time: '14:00', duration: 60, ...s.ceremonies?.review },
      retro: { on: true, time: '15:30', duration: 60, ...s.ceremonies?.retro },
    },
    auto_ceremonies: s.auto_ceremonies ?? true,
    enforce_wip: s.enforce_wip ?? false,
    board_scope: s.board_scope ?? 'sprint',
  };
}

// ───────── prioritas ─────────

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: 'Rendah',
  medium: 'Sedang',
  high: 'Tinggi',
  critical: 'Kritis',
};
export const PRIORITY_RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'critical'];

// ───────── fitur: progres & risiko deadline ─────────

export function featureProgress(f: Feature, items: FeatureItem[]) {
  const mine = items.filter((i) => i.feature_id === f.id);
  const total = mine.length;
  const done = mine.filter((i) => i.done).length;
  const pct = total ? Math.round((done / total) * 100) : f.status === 'done' ? 100 : 0;
  return { total, done, pct };
}

export type Risk = 'done' | 'overdue' | 'at_risk' | 'on_track' | 'unscheduled';

export const RISK_LABEL: Record<Risk, string> = {
  done: 'Selesai',
  overdue: 'Terlambat',
  at_risk: 'Berisiko',
  on_track: 'Sesuai jadwal',
  unscheduled: 'Belum dijadwalkan',
};

/** Penilaian sederhana: bandingkan waktu yang terpakai dengan progres checklist. */
export function featureRisk(f: Feature, pct: number, now = today()): Risk {
  if (f.status === 'done') return 'done';
  if (!f.due_date) return 'unscheduled';
  if (f.due_date < now) return 'overdue';
  if (f.status === 'blocked') return 'at_risk';
  const left = diffDays(now, f.due_date);
  if (left <= 3 && pct < 70) return 'at_risk';
  if (f.start_date && f.start_date <= now) {
    const span = Math.max(1, diffDays(f.start_date, f.due_date));
    const elapsed = (diffDays(f.start_date, now) / span) * 100;
    if (elapsed - pct > 25) return 'at_risk';
  }
  return 'on_track';
}

// ───────── sprint: burndown, kapasitas, velocity ─────────

export function sprintTasks(b: Pick<Bundle, 'tasks'>, sprintId: string) {
  return b.tasks.filter((t) => t.sprint_id === sprintId);
}

export function burndown(sprint: Sprint, tasks: Task[], now = today()) {
  const mine = tasks.filter((t) => t.sprint_id === sprint.id);
  const useCount = mine.every((t) => !t.points);
  const unit = (t: Task) => (useCount ? 1 : t.points);
  const total = mine.reduce((a, t) => a + unit(t), 0);
  const span = Math.max(1, diffDays(sprint.start_date, sprint.end_date));
  const lastDay = Math.min(span, Math.max(0, diffDays(sprint.start_date, now)));
  const points: { day: string; ideal: number; remaining: number | null }[] = [];
  for (let i = 0; i <= span; i++) {
    const day = addDays(sprint.start_date, i);
    const doneBy = mine
      .filter((t) => t.completed_at && localDate(t.completed_at) <= day)
      .reduce((a, t) => a + unit(t), 0);
    points.push({
      day,
      ideal: Math.max(0, total - (total * i) / span),
      remaining: sprint.status === 'planned' || i > lastDay ? null : total - doneBy,
    });
  }
  return { total, unit: useCount ? 'tugas' : 'poin', points };
}

export function sprintCapacityMinutes(sprint: Sprint, members: Member[], focus: number) {
  const weeks = (diffDays(sprint.start_date, sprint.end_date) + 1) / 7;
  return Math.round(members.reduce((a, m) => a + m.capacity_hours, 0) * weeks * focus * 60);
}

export function velocity(sprints: Sprint[]) {
  return sprints
    .filter((s) => s.status === 'completed')
    .slice(-6)
    .map((s) => ({ name: `S${s.number}`, committed: s.committed_points, completed: s.completed_points }));
}

export function avgVelocity(sprints: Sprint[]) {
  const v = velocity(sprints).slice(-3);
  return v.length ? Math.round(v.reduce((a, s) => a + s.completed, 0) / v.length) : 0;
}

/** Rata-rata lama pengerjaan (mulai → selesai) tugas yang selesai 30 hari terakhir, dalam jam. */
export function avgCycleHours(tasks: Task[]) {
  const since = Date.now() - 30 * 86400000;
  const done = tasks.filter(
    (t) => t.completed_at && t.started_at && new Date(t.completed_at).getTime() >= since,
  );
  if (!done.length) return null;
  const total = done.reduce(
    (a, t) => a + (new Date(t.completed_at!).getTime() - new Date(t.started_at!).getTime()),
    0,
  );
  return total / done.length / 3600000;
}

// ───────── lain-lain ─────────

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function byId<T extends { id: string }>(xs: T[]) {
  const m = new Map<string, T>();
  xs.forEach((x) => m.set(x.id, x));
  return m;
}

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
