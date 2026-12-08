import { useMemo, useState, type FormEvent } from 'react';
import * as api from '../lib/api';
import { useProject } from '../context';
import type { Feature, FeatureStatus, Priority } from '../lib/types';
import { Icon } from '../lib/icons';
import { Confirm, Empty, Field, Modal, Progress, useAction } from '../components/ui';
import {
  PRIORITIES,
  PRIORITY_LABEL,
  PRIORITY_RANK,
  RISK_LABEL,
  byId,
  featureProgress,
  featureRisk,
  fmtDate,
  relativeDays,
  type Risk,
} from '../lib/util';

const RISK_TONE: Record<Risk, string> = {
  done: 'green',
  overdue: 'red',
  at_risk: 'orange',
  on_track: 'blue',
  unscheduled: 'gray',
};
const STATUS_LABEL: Record<FeatureStatus, string> = {
  todo: 'Belum mulai',
  in_progress: 'Berjalan',
  blocked: 'Terhambat',
  done: 'Selesai',
};
const PRIO_TONE: Record<Priority, string> = { low: 'gray', medium: 'blue', high: 'orange', critical: 'red' };

type Filter = 'all' | 'open' | 'risk' | 'done';

export default function Features() {
  const { b, reload } = useProject();
  const run = useAction();
  const [filter, setFilter] = useState<Filter>('open');
  const [teamId, setTeamId] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Feature | 'new' | null>(null);
  const [del, setDel] = useState<Feature | null>(null);

  const teams = useMemo(() => byId(b.teams), [b.teams]);

  const rows = useMemo(() => {
    return b.features
      .map((f) => {
        const p = featureProgress(f, b.items);
        return { f, p, risk: featureRisk(f, p.pct) };
      })
      .filter(({ f, risk }) => {
        if (teamId && f.team_id !== teamId) return false;
        if (filter === 'open') return f.status !== 'done';
        if (filter === 'done') return f.status === 'done';
        if (filter === 'risk') return risk === 'overdue' || risk === 'at_risk';
        return true;
      })
      .sort((a, c) => {
        const ad = a.f.due_date ?? '9999';
        const cd = c.f.due_date ?? '9999';
        return ad.localeCompare(cd) || PRIORITY_RANK[a.f.priority] - PRIORITY_RANK[c.f.priority];
      });
  }, [b.features, b.items, filter, teamId]);

  const total = b.features.length;
  const done = b.features.filter((f) => f.status === 'done').length;

  async function toggle(id: string, value: boolean) {
    await run(() => api.put(`/items/${id}`, { done: value }));
    await reload();
  }
  async function setDue(f: Feature, due: string) {
    await run(() =>
      api.put(`/features/${f.id}`, {
        title: f.title,
        team_id: f.team_id,
        start_date: f.start_date?.slice(0, 10) ?? null,
        due_date: due || null,
      }),
    );
    await reload();
  }
  async function markDone(f: Feature, value: boolean) {
    await run(() => api.put(`/features/${f.id}`, { title: f.title, team_id: f.team_id, start_date: f.start_date?.slice(0, 10) ?? null, due_date: f.due_date?.slice(0, 10) ?? null, status: value ? 'done' : 'in_progress' }));
    await reload();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            Daftar <em>fitur</em>
          </h1>
          <p>
            {done} dari {total} fitur selesai. Centang item untuk mencatat kemajuan; status dan risiko tenggat dihitung otomatis.
          </p>
        </div>
        <button className="btn" onClick={() => setEditing('new')}>
          <Icon name="plus" size={18} /> Fitur baru
        </button>
      </div>

      <div className="row between wrap" style={{ marginBottom: 16 }}>
        <div className="pill-tabs" role="tablist">
          {(
            [
              ['open', 'Berjalan'],
              ['risk', 'Berisiko'],
              ['done', 'Selesai'],
              ['all', 'Semua'],
            ] as [Filter, string][]
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
              {l}
            </button>
          ))}
        </div>
        {b.teams.length > 0 && (
          <select className="select sm" style={{ maxWidth: 200 }} value={teamId} onChange={(e) => setTeamId(e.target.value)} aria-label="Filter tim">
            <option value="">Semua tim</option>
            {b.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <Empty
            title={total === 0 ? 'Belum ada fitur' : 'Tidak ada fitur di tampilan ini'}
            body={total === 0 ? 'Tambahkan fitur pertama, lalu pecah menjadi checklist kecil yang bisa dicentang satu per satu.' : 'Ubah filter untuk melihat fitur lain.'}
            action={
              total === 0 ? (
                <button className="btn" onClick={() => setEditing('new')}>
                  Tambah fitur
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="stack">
          {rows.map(({ f, p, risk }) => {
            const open = openId === f.id;
            const items = b.items.filter((i) => i.feature_id === f.id);
            const team = f.team_id ? teams.get(f.team_id) : undefined;
            return (
              <article className="card" key={f.id} style={{ borderLeft: `5px solid ${team?.color ?? 'var(--line-strong)'}` }}>
                <div className="row wrap" style={{ alignItems: 'flex-start' }}>
                  <button
                    onClick={() => setOpenId(open ? null : f.id)}
                    aria-expanded={open}
                    className="grow"
                    style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', minWidth: 200 }}
                  >
                    <h3 style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-0.02em' }}>{f.title}</h3>
                    <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
                      <span className={`badge ${RISK_TONE[risk]}`}>{RISK_LABEL[risk]}</span>
                      <span className={`badge ${PRIO_TONE[f.priority]}`}>{PRIORITY_LABEL[f.priority]}</span>
                      {team && <span className="badge gray">{team.name}</span>}
                      <span className="badge gray">{STATUS_LABEL[f.status]}</span>
                    </div>
                  </button>
                  <div style={{ textAlign: 'right' }}>
                    <div className="small muted">Tenggat</div>
                    <b style={{ color: risk === 'overdue' ? 'var(--red)' : undefined }}>{f.due_date ? fmtDate(f.due_date.slice(0, 10)) : '—'}</b>
                    {f.due_date && f.status !== 'done' && <div className="small muted">{relativeDays(f.due_date.slice(0, 10))}</div>}
                  </div>
                </div>

                <div className="row" style={{ marginTop: 14 }}>
                  <div className="grow">
                    <Progress pct={p.pct} color={f.status === 'done' ? 'var(--green)' : undefined} />
                  </div>
                  <b className="tnum small" style={{ minWidth: 76, textAlign: 'right' }}>
                    {p.total ? `${p.done}/${p.total} · ${p.pct}%` : `${p.pct}%`}
                  </b>
                </div>

                {open && (
                  <div style={{ marginTop: 16 }}>
                    {f.description && <p className="muted" style={{ marginBottom: 12 }}>{f.description}</p>}
                    <div className="stack" style={{ gap: 2 }}>
                      {items.map((it) => (
                        <div className="row" key={it.id}>
                          <label className={`check grow ${it.done ? 'done' : ''}`}>
                            <input type="checkbox" checked={it.done} onChange={(e) => toggle(it.id, e.target.checked)} />
                            <span>{it.title}</span>
                          </label>
                          <button
                            className="icon-btn sm"
                            aria-label={`Hapus “${it.title}”`}
                            onClick={async () => {
                              await run(() => api.del(`/items/${it.id}`));
                              await reload();
                            }}
                          >
                            <Icon name="x" size={14} />
                          </button>
                        </div>
                      ))}
                      {items.length === 0 && <p className="muted small">Belum ada checklist. Tambahkan langkah-langkah kecil di bawah.</p>}
                    </div>
                    <AddItem featureId={f.id} />
                    <div className="divider" />
                    <div className="row wrap">
                      <label className="row small" style={{ gap: 8 }}>
                        <span className="muted">Atur tenggat</span>
                        <input
                          type="date"
                          className="input sm"
                          style={{ width: 160 }}
                          defaultValue={f.due_date?.slice(0, 10) ?? ''}
                          onBlur={(e) => e.target.value !== (f.due_date?.slice(0, 10) ?? '') && setDue(f, e.target.value)}
                        />
                      </label>
                      <span className="grow" />
                      {items.length === 0 && (
                        <button className="btn soft sm" onClick={() => markDone(f, f.status !== 'done')}>
                          {f.status === 'done' ? 'Buka kembali' : 'Tandai selesai'}
                        </button>
                      )}
                      <button className="btn ghost sm" onClick={() => setEditing(f)}>
                        <Icon name="edit" size={14} /> Ubah
                      </button>
                      <button className="btn danger sm" onClick={() => setDel(f)}>
                        <Icon name="trash" size={14} /> Hapus
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {editing && <FeatureModal feature={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {del && (
        <Confirm
          title="Hapus fitur?"
          body={`“${del.title}” dan seluruh checklist-nya akan dihapus. Tugas yang tertaut tidak ikut terhapus.`}
          onClose={() => setDel(null)}
          onConfirm={async () => {
            await run(() => api.del(`/features/${del.id}`));
            await reload();
          }}
        />
      )}
    </>
  );
}

function AddItem({ featureId }: { featureId: string }) {
  const { reload } = useProject();
  const run = useAction();
  const [text, setText] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const r = await run(() => api.post(`/features/${featureId}/items`, { title: text }));
    if (r) {
      setText('');
      await reload();
    }
  }
  return (
    <form className="row" style={{ marginTop: 8 }} onSubmit={submit}>
      <input className="input sm" placeholder="Tambah item checklist…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Item checklist baru" />
      <button className="btn soft sm" disabled={!text.trim()}>
        Tambah
      </button>
    </form>
  );
}

function FeatureModal({ feature, onClose }: { feature?: Feature; onClose: () => void }) {
  const { b, reload } = useProject();
  const run = useAction();
  const [f, setF] = useState({
    title: feature?.title ?? '',
    description: feature?.description ?? '',
    team_id: feature?.team_id ?? '',
    priority: (feature?.priority ?? 'medium') as Priority,
    status: (feature?.status ?? 'todo') as FeatureStatus,
    start_date: feature?.start_date?.slice(0, 10) ?? '',
    due_date: feature?.due_date?.slice(0, 10) ?? '',
    points: feature?.points ?? 0,
  });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const badDates = !!f.start_date && !!f.due_date && f.due_date < f.start_date;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!f.title.trim() || badDates) return;
    setBusy(true);
    const body = {
      title: f.title,
      description: f.description,
      team_id: f.team_id || null,
      priority: f.priority,
      status: feature ? f.status : undefined,
      start_date: f.start_date || null,
      due_date: f.due_date || null,
      points: Number(f.points) || 0,
    };
    const r = await run(() => (feature ? api.put(`/features/${feature.id}`, body) : api.post(`/projects/${b.project.id}/features`, body)));
    setBusy(false);
    if (r) {
      await reload();
      onClose();
    }
  }

  return (
    <Modal title={feature ? 'Ubah fitur' : 'Fitur baru'} onClose={onClose} wide>
      <form className="stack" onSubmit={save}>
        <Field label="Nama fitur">
          <input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} autoFocus required />
        </Field>
        <Field label="Deskripsi">
          <textarea className="textarea" value={f.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
        <div className="form-grid two">
          <Field label="Tim penanggung jawab">
            <select className="select" value={f.team_id} onChange={(e) => set('team_id', e.target.value)}>
              <option value="">Belum ditentukan</option>
              {b.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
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
          <Field label="Mulai">
            <input className="input" type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} />
          </Field>
          <Field label="Tenggat">
            <input className="input" type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} />
          </Field>
          <Field label="Poin (ukuran relatif)">
            <input className="input" type="number" min={0} value={f.points} onChange={(e) => set('points', Number(e.target.value))} />
          </Field>
          {feature && (
            <Field label="Status" hint="Dengan checklist, status mengikuti centangan.">
              <select className="select" value={f.status} onChange={(e) => set('status', e.target.value as FeatureStatus)}>
                {(Object.keys(STATUS_LABEL) as FeatureStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        {badDates && <p className="error-text">Tenggat tidak boleh sebelum tanggal mulai.</p>}
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button className="btn" disabled={busy || !f.title.trim() || badDates}>
            {busy ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
