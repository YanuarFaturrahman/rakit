import { useState } from 'react';
import * as api from '../lib/api';
import { useProject } from '../context';
import type { Priority, Task } from '../lib/types';
import { Confirm, Field, Modal, useAction } from './ui';
import { PRIORITIES, PRIORITY_LABEL } from '../lib/util';

interface Props {
  task?: Task;
  defaults?: Partial<Task>;
  onClose: () => void;
}

/** Buat atau ubah tugas. Dipakai di board dan backlog. */
export function TaskModal({ task, defaults, onClose }: Props) {
  const { b, settings, reload } = useProject();
  const run = useAction();
  const active = b.sprints.find((s) => s.status === 'active');
  const [f, setF] = useState({
    title: task?.title ?? '',
    description: task?.description ?? '',
    feature_id: task?.feature_id ?? defaults?.feature_id ?? '',
    sprint_id: task ? task.sprint_id ?? '' : defaults?.sprint_id ?? active?.id ?? '',
    assignee_id: task?.assignee_id ?? '',
    status: task?.status ?? defaults?.status ?? 'backlog',
    priority: (task?.priority ?? 'medium') as Priority,
    points: task?.points ?? 0,
    hours: task ? +(task.estimate_minutes / 60).toFixed(2) : 0,
    due_date: task?.due_date?.slice(0, 10) ?? '',
    blocked: task?.blocked ?? false,
    blocked_reason: task?.blocked_reason ?? '',
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const planned = b.sprints.filter((s) => s.status !== 'completed');
  const statuses = [{ key: 'backlog', label: 'Backlog' }, ...settings.columns.map((c) => ({ key: c.key, label: c.label }))];

  async function save() {
    if (!f.title.trim()) return;
    setBusy(true);
    const body = {
      title: f.title,
      description: f.description,
      feature_id: f.feature_id || null,
      sprint_id: f.sprint_id || null,
      assignee_id: f.assignee_id || null,
      status: f.status,
      priority: f.priority,
      points: Number(f.points) || 0,
      estimate_minutes: Math.round((Number(f.hours) || 0) * 60),
      due_date: f.due_date || null,
      blocked: f.blocked,
      blocked_reason: f.blocked ? f.blocked_reason : '',
    };
    const r = await run(() => (task ? api.put(`/tasks/${task.id}`, body) : api.post(`/projects/${b.project.id}/tasks`, body)));
    setBusy(false);
    if (r) {
      await reload();
      onClose();
    }
  }

  return (
    <>
      <Modal title={task ? 'Ubah tugas' : 'Tugas baru'} onClose={onClose} wide>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Judul">
            <input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} autoFocus required />
          </Field>
          <Field label="Deskripsi">
            <textarea className="textarea" value={f.description} onChange={(e) => set('description', e.target.value)} />
          </Field>
          <div className="form-grid two">
            <Field label="Fitur">
              <select className="select" value={f.feature_id} onChange={(e) => set('feature_id', e.target.value)}>
                <option value="">Tanpa fitur</option>
                {b.features.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Penanggung jawab">
              <select className="select" value={f.assignee_id} onChange={(e) => set('assignee_id', e.target.value)}>
                <option value="">Belum ditentukan</option>
                {b.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sprint">
              <select className="select" value={f.sprint_id} onChange={(e) => set('sprint_id', e.target.value)}>
                <option value="">Backlog produk</option>
                {planned.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.status === 'active' ? '(aktif)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status">
              <select className="select" value={f.status} onChange={(e) => set('status', e.target.value)}>
                {statuses.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Prioritas">
              <select className="select" value={f.priority} onChange={(e) => set('priority', e.target.value as Priority)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tenggat">
              <input className="input" type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} />
            </Field>
            <Field label="Poin cerita" hint="Ukuran relatif (1, 2, 3, 5, 8…).">
              <input className="input" type="number" min={0} max={100} value={f.points} onChange={(e) => set('points', Number(e.target.value))} />
            </Field>
            <Field label="Estimasi (jam)">
              <input className="input" type="number" min={0} step={0.25} value={f.hours} onChange={(e) => set('hours', Number(e.target.value))} />
            </Field>
          </div>
          <label className="check">
            <input type="checkbox" checked={f.blocked} onChange={(e) => set('blocked', e.target.checked)} />
            <span>Terhambat</span>
          </label>
          {f.blocked && (
            <Field label="Apa yang menghambat?">
              <input className="input" value={f.blocked_reason} onChange={(e) => set('blocked_reason', e.target.value)} placeholder="mis. menunggu akses API dari klien" />
            </Field>
          )}
          <div className="modal-foot" style={{ justifyContent: task ? 'space-between' : 'flex-end' }}>
            {task && (
              <button type="button" className="btn danger" onClick={() => setConfirmDelete(true)}>
                Hapus
              </button>
            )}
            <div className="row">
              <button type="button" className="btn ghost" onClick={onClose}>
                Batal
              </button>
              <button className="btn" disabled={busy || !f.title.trim()}>
                {busy ? 'Menyimpan…' : 'Simpan'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      {confirmDelete && task && (
        <Confirm
          title="Hapus tugas?"
          body={`“${task.title}” akan dihapus permanen, termasuk catatan waktunya yang tertaut.`}
          onClose={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await run(() => api.del(`/tasks/${task.id}`));
            await reload();
            onClose();
          }}
        />
      )}
    </>
  );
}
