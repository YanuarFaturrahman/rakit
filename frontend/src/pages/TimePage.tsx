import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import * as api from '../lib/api';
import { useProject } from '../context';
import type { EventKind, EventRow, TimeRow } from '../lib/types';
import { Icon } from '../lib/icons';
import { Confirm, Empty, Field, Modal, useAction } from '../components/ui';
import { HBars } from '../components/charts';
import {
  addDays,
  byId,
  fmtClock,
  fmtDate,
  fmtDay,
  fmtHours,
  fmtMinutes,
  isWeekend,
  startOfWeek,
  sum,
  today,
} from '../lib/util';

const EVENT_LABEL: Record<EventKind, string> = {
  planning: 'Planning',
  review: 'Review',
  retro: 'Retrospektif',
  daily: 'Daily',
  milestone: 'Tonggak',
  release: 'Rilis',
  meeting: 'Rapat',
};
const EVENT_COLOR: Record<EventKind, string> = {
  planning: '#3B6CF6',
  review: '#1FBF8F',
  retro: '#F0568B',
  daily: '#8B5CF6',
  milestone: '#F5A524',
  release: '#EF6C4D',
  meeting: '#6D3AE0',
};

export default function TimePage() {
  const { b } = useProject();
  const run = useAction();
  const [weekStart, setWeekStart] = useState(startOfWeek(today()));
  const [rows, setRows] = useState<TimeRow[]>([]);
  const [running, setRunning] = useState<TimeRow | null>(null);
  const [now, setNow] = useState(Date.now());
  const [logOpen, setLogOpen] = useState(false);
  const [eventEdit, setEventEdit] = useState<EventRow | 'new' | null>(null);
  const [delRow, setDelRow] = useState<TimeRow | null>(null);
  const weekEnd = addDays(weekStart, 6);

  const loadTime = useCallback(async () => {
    const [list, timer] = await Promise.all([
      api.get<TimeRow[]>(`/projects/${b.project.id}/time?from=${weekStart}&to=${weekEnd}`),
      api.get<TimeRow | null>('/timer'),
    ]);
    setRows(list.filter((r) => !r.timer_started_at));
    setRunning(timer);
  }, [b.project.id, weekStart, weekEnd]);

  useEffect(() => {
    void loadTime().catch(() => undefined);
  }, [loadTime]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const members = useMemo(() => byId(b.members), [b.members]);
  const tasks = useMemo(() => byId(b.tasks), [b.tasks]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const totalMin = sum(rows.map((r) => r.minutes));

  const perMember = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => m.set(r.member_id ?? '-', (m.get(r.member_id ?? '-') ?? 0) + r.minutes));
    return [...m.entries()]
      .map(([id, minutes]) => ({ label: members.get(id)?.name ?? 'Tanpa anggota', value: minutes, color: members.get(id)?.color, sub: fmtHours(minutes) }))
      .sort((a, c) => c.value - a.value);
  }, [rows, members]);

  const capacityMin = sum(b.members.map((m) => m.capacity_hours)) * 60;

  const [timerTask, setTimerTask] = useState('');
  const [timerMember, setTimerMember] = useState('');
  const openTasks = b.tasks.filter((t) => t.status !== 'done' && t.status !== 'backlog');

  async function startTimer() {
    const r = await run(() =>
      api.post<TimeRow>(`/projects/${b.project.id}/timer/start`, { task_id: timerTask || null, member_id: timerMember || null, work_date: today() }),
    );
    if (r) {
      setNow(Date.now());
      await loadTime();
    }
  }
  async function stopTimer() {
    await run(() => api.post('/timer/stop', {}), 'Timer dihentikan, durasi tercatat');
    await loadTime();
  }

  const elapsed = running?.timer_started_at ? (now - new Date(running.timer_started_at).getTime()) / 1000 : 0;
  const runningHere = running && running.project_id === b.project.id;

  const events = b.events.filter((e) => e.starts_on.slice(0, 10) >= weekStart && e.starts_on.slice(0, 10) <= weekEnd);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            Manajemen <em>waktu</em>
          </h1>
          <p>Catat jam kerja per tugas, pantau beban tim, dan lihat agenda seremoni minggu ini.</p>
        </div>
        <div className="head-actions">
          <button className="btn ghost" onClick={() => setEventEdit('new')}>
            <Icon name="calendar" size={16} /> Agenda
          </button>
          <button className="btn" onClick={() => setLogOpen(true)}>
            <Icon name="plus" size={16} /> Catat waktu
          </button>
        </div>
      </div>

      <div className="stack" style={{ gap: 20 }}>
        {runningHere ? (
          <div className="timer-bar" role="timer">
            <span className="timer-clock">{fmtClock(elapsed)}</span>
            <div className="grow">
              <b>{running.task_title ?? 'Tanpa tugas'}</b>
              <div style={{ opacity: 0.8, fontSize: 13 }}>{running.member_id ? members.get(running.member_id)?.name : ''}</div>
            </div>
            <button className="btn" style={{ background: '#fff', color: 'var(--primary)' }} onClick={stopTimer}>
              <Icon name="stop" size={14} /> Berhenti
            </button>
          </div>
        ) : (
          <section className="card">
            <div className="row wrap">
              <select className="select" style={{ flex: '2 1 220px' }} value={timerTask} onChange={(e) => setTimerTask(e.target.value)} aria-label="Tugas untuk timer">
                <option value="">Tanpa tugas tertentu</option>
                {openTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <select className="select" style={{ flex: '1 1 160px' }} value={timerMember} onChange={(e) => setTimerMember(e.target.value)} aria-label="Anggota">
                <option value="">Siapa yang bekerja?</option>
                {b.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <button className="btn" onClick={startTimer}>
                <Icon name="play" size={14} /> Mulai timer
              </button>
            </div>
            {running && !runningHere && <p className="hint" style={{ marginTop: 8 }}>Timer di proyek “{running.project_name}” sedang berjalan; memulai di sini menghentikannya.</p>}
          </section>
        )}

        <div className="row between wrap">
          <div className="row">
            <button className="icon-btn" aria-label="Minggu sebelumnya" onClick={() => setWeekStart(addDays(weekStart, -7))}>
              <Icon name="chevronLeft" />
            </button>
            <b>
              {fmtDate(weekStart)} – {fmtDate(weekEnd, true)}
            </b>
            <button className="icon-btn" aria-label="Minggu berikutnya" onClick={() => setWeekStart(addDays(weekStart, 7))}>
              <Icon name="chevronRight" />
            </button>
            <button className="btn ghost sm" onClick={() => setWeekStart(startOfWeek(today()))}>
              Minggu ini
            </button>
          </div>
          <span className="badge">
            {fmtHours(totalMin)} tercatat{capacityMin ? ` dari ${fmtHours(capacityMin)} kapasitas` : ''}
          </span>
        </div>

        <div className="week">
          {days.map((d) => {
            const dayRows = rows.filter((r) => r.work_date.slice(0, 10) === d);
            const dayMin = sum(dayRows.map((r) => r.minutes));
            const dayEvents = events.filter((e) => e.starts_on.slice(0, 10) === d);
            return (
              <div key={d} className={`wk-day ${d === today() ? 'today' : ''} ${isWeekend(d) ? 'we' : ''}`}>
                <h5>
                  <span>{fmtDay(d)}</span>
                  {dayMin > 0 && <span className="tnum">{fmtMinutes(dayMin)}</span>}
                </h5>
                {dayEvents.map((e) => (
                  <button key={e.id} className="ev" style={{ ['--c' as string]: EVENT_COLOR[e.kind] }} onClick={() => setEventEdit(e)}>
                    {e.title}
                    <small>
                      {e.start_time.slice(0, 5)} · {fmtMinutes(e.duration_minutes)}
                    </small>
                  </button>
                ))}
              </div>
            );
          })}
        </div>

        <div className="grid split">
          <section className="card">
            <div className="card-head">
              <h2 className="section">Catatan waktu</h2>
            </div>
            {rows.length === 0 ? (
              <Empty title="Belum ada catatan minggu ini" body="Mulai timer atau catat manual setelah selesai mengerjakan sesuatu." />
            ) : (
              rows.map((r) => (
                <div className="list-row" key={r.id}>
                  <div className="grow">
                    <b>{r.task_id ? tasks.get(r.task_id)?.title ?? r.task_title : 'Tanpa tugas'}</b>
                    <div className="muted small">
                      {fmtDay(r.work_date.slice(0, 10))}
                      {r.member_id && members.get(r.member_id) ? ` · ${members.get(r.member_id)!.name}` : ''}
                      {r.note ? ` · ${r.note}` : ''}
                    </div>
                  </div>
                  <b className="tnum">{fmtMinutes(r.minutes)}</b>
                  <button className="icon-btn sm" aria-label="Hapus catatan" onClick={() => setDelRow(r)}>
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              ))
            )}
          </section>
          <section className="card">
            <div className="card-head">
              <h2 className="section">Per anggota</h2>
            </div>
            {perMember.length === 0 ? <p className="muted">Belum ada data.</p> : <HBars rows={perMember} />}
          </section>
        </div>
      </div>

      {logOpen && <LogModal onClose={() => setLogOpen(false)} onSaved={loadTime} />}
      {eventEdit && <EventModal ev={eventEdit === 'new' ? undefined : eventEdit} onClose={() => setEventEdit(null)} />}
      {delRow && (
        <Confirm
          title="Hapus catatan waktu?"
          body={`${fmtMinutes(delRow.minutes)} pada ${fmtDay(delRow.work_date.slice(0, 10))} akan dihapus.`}
          onClose={() => setDelRow(null)}
          onConfirm={async () => {
            await run(() => api.del(`/time/${delRow.id}`));
            await loadTime();
          }}
        />
      )}
    </>
  );
}

function LogModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const { b } = useProject();
  const run = useAction();
  const [f, setF] = useState({ task_id: '', member_id: '', work_date: today(), hours: 1, note: '' });
  const minutes = Math.round(f.hours * 60);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (minutes < 1) return;
    const r = await run(
      () => api.post(`/projects/${b.project.id}/time`, { task_id: f.task_id || null, member_id: f.member_id || null, work_date: f.work_date, minutes, note: f.note }),
      'Waktu tercatat',
    );
    if (r) {
      await onSaved();
      onClose();
    }
  }
  return (
    <Modal title="Catat waktu" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Tugas">
          <select className="select" value={f.task_id} onChange={(e) => setF({ ...f, task_id: e.target.value })}>
            <option value="">Tanpa tugas tertentu</option>
            {b.tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-grid two">
          <Field label="Anggota">
            <select className="select" value={f.member_id} onChange={(e) => setF({ ...f, member_id: e.target.value })}>
              <option value="">Tidak dipilih</option>
              {b.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tanggal">
            <input className="input" type="date" value={f.work_date} onChange={(e) => setF({ ...f, work_date: e.target.value })} required />
          </Field>
        </div>
        <Field label="Durasi (jam)" hint={`${fmtMinutes(minutes)}`}>
          <input className="input" type="number" min={0.25} max={24} step={0.25} value={f.hours} onChange={(e) => setF({ ...f, hours: Number(e.target.value) })} required />
        </Field>
        <Field label="Catatan">
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button className="btn" disabled={minutes < 1}>
            Simpan
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EventModal({ ev, onClose }: { ev?: EventRow; onClose: () => void }) {
  const { b, reload } = useProject();
  const run = useAction();
  const [f, setF] = useState({
    title: ev?.title ?? '',
    kind: (ev?.kind ?? 'meeting') as EventKind,
    starts_on: ev?.starts_on.slice(0, 10) ?? today(),
    start_time: ev?.start_time.slice(0, 5) ?? '10:00',
    duration: ev?.duration_minutes ?? 60,
    notes: ev?.notes ?? '',
  });
  const [del, setDel] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    const body = { title: f.title, kind: f.kind, starts_on: f.starts_on, start_time: f.start_time, duration_minutes: f.duration, notes: f.notes, sprint_id: ev?.sprint_id ?? null };
    const r = await run(() => (ev ? api.put(`/events/${ev.id}`, body) : api.post(`/projects/${b.project.id}/events`, body)));
    if (r) {
      await reload();
      onClose();
    }
  }
  return (
    <>
      <Modal title={ev ? 'Ubah agenda' : 'Agenda baru'} onClose={onClose}>
        <form className="stack" onSubmit={save}>
          <Field label="Judul">
            <input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required autoFocus />
          </Field>
          <div className="form-grid two">
            <Field label="Jenis">
              <select className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as EventKind })}>
                {(Object.keys(EVENT_LABEL) as EventKind[]).map((k) => (
                  <option key={k} value={k}>
                    {EVENT_LABEL[k]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tanggal">
              <input className="input" type="date" value={f.starts_on} onChange={(e) => setF({ ...f, starts_on: e.target.value })} required />
            </Field>
            <Field label="Jam mulai">
              <input className="input" type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} required />
            </Field>
            <Field label="Durasi (menit)">
              <input className="input" type="number" min={5} step={5} value={f.duration} onChange={(e) => setF({ ...f, duration: Number(e.target.value) })} />
            </Field>
          </div>
          <Field label="Catatan">
            <textarea className="textarea" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </Field>
          <div className="modal-foot" style={{ justifyContent: ev ? 'space-between' : 'flex-end' }}>
            {ev && (
              <button type="button" className="btn danger" onClick={() => setDel(true)}>
                Hapus
              </button>
            )}
            <div className="row">
              <button type="button" className="btn ghost" onClick={onClose}>
                Batal
              </button>
              <button className="btn">Simpan</button>
            </div>
          </div>
        </form>
      </Modal>
      {del && ev && (
        <Confirm
          title="Hapus agenda?"
          body={`“${ev.title}” akan dihapus dari jadwal.`}
          onClose={() => setDel(false)}
          onConfirm={async () => {
            await run(() => api.del(`/events/${ev.id}`));
            await reload();
            onClose();
          }}
        />
      )}
    </>
  );
}
