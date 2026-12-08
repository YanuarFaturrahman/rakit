import { useMemo, useState, type FormEvent } from 'react';
import * as api from '../lib/api';
import { useProject } from '../context';
import type { Sprint, Task } from '../lib/types';
import { Icon } from '../lib/icons';
import { BurndownChart, VelocityChart } from '../components/charts';
import { Confirm, Empty, Field, Modal, Progress, useAction } from '../components/ui';
import { TaskModal } from '../components/TaskModal';
import {
  PRIORITY_LABEL,
  PRIORITY_RANK,
  addDays,
  avgVelocity,
  burndown,
  byId,
  diffDays,
  fmtDate,
  fmtHours,
  fmtMinutes,
  sprintCapacityMinutes,
  sum,
  today,
} from '../lib/util';

export default function Sprints() {
  const { b, reload } = useProject();
  const run = useAction();
  const [newSprint, setNewSprint] = useState(false);
  const [finish, setFinish] = useState<Sprint | null>(null);
  const [editTask, setEditTask] = useState<Task | 'new' | null>(null);
  const [delSprint, setDelSprint] = useState<Sprint | null>(null);

  const active = b.sprints.find((s) => s.status === 'active');
  const planned = b.sprints.filter((s) => s.status === 'planned');
  const completed = b.sprints.filter((s) => s.status === 'completed').reverse();
  const backlog = useMemo(
    () => b.tasks.filter((t) => !t.sprint_id).sort((a, c) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[c.priority] || a.position - c.position),
    [b.tasks],
  );
  const features = useMemo(() => byId(b.features), [b.features]);
  const velocity = avgVelocity(b.sprints);

  async function assign(taskId: string, sprintId: string | null) {
    const t = b.tasks.find((x) => x.id === taskId);
    if (!t) return;
    await run(() =>
      api.put(`/tasks/${taskId}`, {
        title: t.title,
        feature_id: t.feature_id,
        sprint_id: sprintId,
        assignee_id: t.assignee_id,
        due_date: t.due_date?.slice(0, 10) ?? null,
        // tugas yang sudah berjalan di sprint aktif tidak diubah statusnya
        status: sprintId ? (t.status === 'backlog' && active?.id === sprintId ? 'todo' : t.status) : 'backlog',
      }),
    );
    await reload();
  }

  async function start(s: Sprint) {
    const r = await run(() => api.post(`/sprints/${s.id}/start`), `${s.name} dimulai`);
    if (r) await reload();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            Perencanaan <em>sprint</em>
          </h1>
          <p>
            {velocity > 0 ? `Rata-rata velocity ${velocity} poin per sprint (3 terakhir). ` : ''}
            Susun backlog, isi sprint sesuai kapasitas, lalu mulai.
          </p>
        </div>
        <div className="head-actions">
          <button className="btn ghost" onClick={() => setEditTask('new')}>
            <Icon name="plus" size={16} /> Tugas
          </button>
          <button className="btn" onClick={() => setNewSprint(true)}>
            <Icon name="plus" size={16} /> Sprint baru
          </button>
        </div>
      </div>

      <div className="stack" style={{ gap: 20 }}>
        {active && (
          <SprintCard sprint={active} onTask={setEditTask} onFinish={() => setFinish(active)} features={features} />
        )}
        {planned.map((s) => (
          <SprintCard key={s.id} sprint={s} onTask={setEditTask} onStart={() => start(s)} onDelete={() => setDelSprint(s)} canStart={!active} features={features} />
        ))}

        <section className="card">
          <div className="card-head">
            <h2 className="section">Backlog produk · {backlog.length}</h2>
          </div>
          {backlog.length === 0 ? (
            <Empty title="Backlog kosong" body="Tugas yang belum masuk sprint tampil di sini, diurutkan menurut prioritas." />
          ) : (
            <div className="table-wrap">
              <table className="t">
                <thead>
                  <tr>
                    <th>Tugas</th>
                    <th>Prioritas</th>
                    <th>Poin</th>
                    <th>Estimasi</th>
                    <th>Masukkan ke</th>
                  </tr>
                </thead>
                <tbody>
                  {backlog.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <button style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', fontWeight: 700 }} onClick={() => setEditTask(t)}>
                          {t.title}
                        </button>
                        {t.feature_id && features.get(t.feature_id) && <div className="muted small">{features.get(t.feature_id)!.title}</div>}
                      </td>
                      <td>{PRIORITY_LABEL[t.priority]}</td>
                      <td className="tnum">{t.points || '—'}</td>
                      <td className="tnum">{t.estimate_minutes ? fmtMinutes(t.estimate_minutes) : '—'}</td>
                      <td>
                        <select
                          className="select sm"
                          value=""
                          onChange={(e) => e.target.value && assign(t.id, e.target.value)}
                          aria-label={`Masukkan “${t.title}” ke sprint`}
                          disabled={!active && planned.length === 0}
                        >
                          <option value="">Pilih sprint…</option>
                          {[...(active ? [active] : []), ...planned].map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {backlog.length > 0 && !active && planned.length === 0 && (
            <p className="hint" style={{ marginTop: 10 }}>
              Buat sprint terlebih dahulu agar tugas bisa dimasukkan.
            </p>
          )}
        </section>

        {completed.length > 0 && (
          <div className="grid split-even">
            <section className="card">
              <div className="card-head">
                <h2 className="section">Velocity</h2>
              </div>
              <VelocityChart sprints={b.sprints} />
            </section>
            <section className="card">
              <div className="card-head">
                <h2 className="section">Riwayat sprint</h2>
              </div>
              {completed.map((s) => {
                const pct = s.committed_points ? Math.round((s.completed_points / s.committed_points) * 100) : 0;
                return (
                  <div className="list-row" key={s.id}>
                    <div className="grow">
                      <b>{s.name}</b>
                      <div className="muted small">
                        {fmtDate(s.start_date.slice(0, 10))} – {fmtDate(s.end_date.slice(0, 10))}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <b className="tnum">
                        {s.completed_points}/{s.committed_points}
                      </b>
                      <div className="muted small">{pct}% tercapai</div>
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
        )}
      </div>

      {newSprint && <SprintModal onClose={() => setNewSprint(false)} />}
      {finish && <FinishModal sprint={finish} onClose={() => setFinish(null)} />}
      {editTask && <TaskModal task={editTask === 'new' ? undefined : editTask} defaults={{ sprint_id: null, status: 'backlog' }} onClose={() => setEditTask(null)} />}
      {delSprint && (
        <Confirm
          title="Hapus sprint?"
          body={`${delSprint.name} akan dihapus. Tugas di dalamnya kembali ke backlog.`}
          onClose={() => setDelSprint(null)}
          onConfirm={async () => {
            await run(() => api.del(`/sprints/${delSprint.id}`));
            await reload();
          }}
        />
      )}
    </>
  );
}

function SprintCard({
  sprint: s,
  onTask,
  onStart,
  onFinish,
  onDelete,
  canStart,
  features,
}: {
  sprint: Sprint;
  onTask: (t: Task) => void;
  onStart?: () => void;
  onFinish?: () => void;
  onDelete?: () => void;
  canStart?: boolean;
  features: Map<string, { title: string }>;
}) {
  const { b, settings, reload } = useProject();
  const run = useAction();
  const tasks = b.tasks.filter((t) => t.sprint_id === s.id);
  const points = sum(tasks.map((t) => t.points));
  const donePts = sum(tasks.filter((t) => t.status === 'done').map((t) => t.points));
  const est = sum(tasks.map((t) => t.estimate_minutes));
  const cap = sprintCapacityMinutes(s, b.members, b.project.focus_factor);
  const over = cap > 0 && est > cap;
  const start = s.start_date.slice(0, 10);
  const end = s.end_date.slice(0, 10);
  const left = diffDays(today(), end);
  const bd = s.status === 'active' ? burndown(s, b.tasks) : null;
  const doneTasks = tasks.filter((t) => t.status === 'done').length;

  return (
    <section className="card" style={s.status === 'active' ? { borderColor: 'var(--primary)', borderWidth: 2 } : undefined}>
      <div className="row between wrap" style={{ marginBottom: 14, alignItems: 'flex-start' }}>
        <div>
          <div className="row" style={{ gap: 8 }}>
            <h2 className="section">{s.name}</h2>
            <span className={`badge ${s.status === 'active' ? 'green' : 'gray'}`}>{s.status === 'active' ? 'Aktif' : 'Direncanakan'}</span>
          </div>
          <p className="muted small">
            {fmtDate(start)} – {fmtDate(end)}
            {s.status === 'active' && ` · ${left >= 0 ? `${left + 1} hari tersisa` : `lewat ${-left} hari`}`}
          </p>
          {s.goal && <p style={{ marginTop: 6 }}>🎯 {s.goal}</p>}
        </div>
        <div className="row">
          {onDelete && (
            <button className="icon-btn" onClick={onDelete} aria-label="Hapus sprint">
              <Icon name="trash" size={18} />
            </button>
          )}
          {onStart && (
            <button className="btn" onClick={onStart} disabled={!canStart || tasks.length === 0} title={!canStart ? 'Selesaikan sprint aktif lebih dulu' : tasks.length === 0 ? 'Masukkan tugas lebih dulu' : undefined}>
              <Icon name="play" size={14} /> Mulai sprint
            </button>
          )}
          {onFinish && (
            <button className="btn" onClick={onFinish}>
              <Icon name="flag" size={16} /> Selesaikan
            </button>
          )}
        </div>
      </div>

      <div className="grid cols-3" style={{ marginBottom: 14 }}>
        <div>
          <div className="row between small" style={{ marginBottom: 4 }}>
            <b>Poin</b>
            <span className="muted tnum">
              {s.status === 'active' ? `${donePts}/${points}` : points}
            </span>
          </div>
          <Progress pct={points ? (donePts / points) * 100 : 0} color="var(--green)" />
        </div>
        <div>
          <div className="row between small" style={{ marginBottom: 4 }}>
            <b>Tugas</b>
            <span className="muted tnum">
              {doneTasks}/{tasks.length}
            </span>
          </div>
          <Progress pct={tasks.length ? (doneTasks / tasks.length) * 100 : 0} color="var(--blue)" />
        </div>
        <div>
          <div className="row between small" style={{ marginBottom: 4 }}>
            <b>Kapasitas</b>
            <span className="muted tnum" style={{ color: over ? 'var(--red)' : undefined }}>
              {fmtHours(est)} / {fmtHours(cap)}
            </span>
          </div>
          <Progress pct={cap ? (est / cap) * 100 : 0} color={over ? 'var(--red)' : 'var(--primary)'} />
        </div>
      </div>
      {over && (
        <div className="notice bad" style={{ marginBottom: 14 }}>
          <Icon name="alert" size={18} />
          <span>Estimasi melebihi kapasitas tim ({settings.columns.length ? `faktor fokus ${Math.round(b.project.focus_factor * 100)}%` : ''}). Kurangi lingkup atau perpanjang sprint.</span>
        </div>
      )}

      {bd && bd.total > 0 && (
        <div style={{ marginBottom: 14 }}>
          <BurndownChart data={bd.points} unit={bd.unit} />
        </div>
      )}

      {tasks.length === 0 ? (
        <p className="muted">Belum ada tugas. Masukkan dari backlog di bawah.</p>
      ) : (
        <div>
          {tasks
            .sort((a, c) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[c.priority])
            .map((t) => (
              <div className="list-row" key={t.id}>
                <span className={`dot`} style={{ ['--c' as string]: t.status === 'done' ? 'var(--green)' : 'var(--line-strong)' }} />
                <button
                  className="grow"
                  style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', textDecoration: t.status === 'done' ? 'line-through' : undefined, color: t.status === 'done' ? 'var(--ink-3)' : undefined, fontWeight: 600 }}
                  onClick={() => onTask(t)}
                >
                  {t.title}
                  {t.feature_id && features.get(t.feature_id) && <span className="muted small"> · {features.get(t.feature_id)!.title}</span>}
                </button>
                <span className="muted small tnum">{t.points ? `${t.points} poin` : ''}</span>
                {s.status === 'planned' && (
                  <button
                    className="icon-btn sm"
                    aria-label="Kembalikan ke backlog"
                    onClick={async () => {
                      await run(() =>
                        api.put(`/tasks/${t.id}`, { title: t.title, feature_id: t.feature_id, sprint_id: null, assignee_id: t.assignee_id, due_date: t.due_date?.slice(0, 10) ?? null, status: 'backlog' }),
                      );
                      await reload();
                    }}
                  >
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

function SprintModal({ onClose }: { onClose: () => void }) {
  const { b, reload } = useProject();
  const run = useAction();
  const last = b.sprints.length ? b.sprints[b.sprints.length - 1].end_date.slice(0, 10) : today();
  const start0 = b.sprints.length ? addDays(last, 1) : today();
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [start, setStart] = useState(start0);
  const [end, setEnd] = useState(addDays(start0, b.project.sprint_length_days - 1));
  const bad = end < start;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (bad) return;
    const r = await run(() => api.post(`/projects/${b.project.id}/sprints`, { name, goal, start_date: start, end_date: end }), 'Sprint dibuat');
    if (r) {
      await reload();
      onClose();
    }
  }
  return (
    <Modal title="Sprint baru" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Nama" hint="Kosongkan untuk penomoran otomatis.">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Tujuan sprint" hint="Satu kalimat: apa yang dicapai pada akhir sprint?">
          <input className="input" value={goal} onChange={(e) => setGoal(e.target.value)} />
        </Field>
        <div className="form-grid two">
          <Field label="Mulai">
            <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
          </Field>
          <Field label="Selesai">
            <input className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} required />
          </Field>
        </div>
        {bad && <p className="error-text">Tanggal selesai tidak boleh sebelum tanggal mulai.</p>}
        <p className="hint">Jadwal planning, review, dan retrospektif ikut dibuat otomatis di agenda.</p>
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button className="btn" disabled={bad}>
            Buat sprint
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FinishModal({ sprint, onClose }: { sprint: Sprint; onClose: () => void }) {
  const { b, reload } = useProject();
  const run = useAction();
  const planned = b.sprints.filter((s) => s.status === 'planned');
  const [target, setTarget] = useState(planned[0]?.id ?? '');
  const left = b.tasks.filter((t) => t.sprint_id === sprint.id && t.status !== 'done');
  const done = b.tasks.filter((t) => t.sprint_id === sprint.id && t.status === 'done');
  return (
    <Modal title={`Selesaikan ${sprint.name}`} onClose={onClose}>
      <div className="stack">
        <p>
          <b>{done.length}</b> tugas selesai ({sum(done.map((t) => t.points))} poin).{' '}
          {left.length > 0 ? (
            <>
              <b>{left.length}</b> belum selesai.
            </>
          ) : (
            'Semua tugas selesai.'
          )}
        </p>
        {left.length > 0 && (
          <Field label="Pindahkan yang belum selesai ke">
            <select className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Backlog produk</option>
              {planned.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <p className="hint">Setelah ini, buka halaman Retro untuk mencatat hal yang berjalan baik dan yang perlu diperbaiki.</p>
        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button
            className="btn"
            onClick={async () => {
              const r = await run(() => api.post(`/sprints/${sprint.id}/complete`, { move_to: target || null }), 'Sprint selesai');
              if (r) {
                await reload();
                onClose();
              }
            }}
          >
            Selesaikan sprint
          </button>
        </div>
      </div>
    </Modal>
  );
}
