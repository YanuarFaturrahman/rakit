import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../lib/api';
import { useProject } from '../context';
import type { Task } from '../lib/types';
import { Icon } from '../lib/icons';
import { Avatar, Empty, useAction, useToast } from '../components/ui';
import { TaskModal } from '../components/TaskModal';
import { PRIORITY_LABEL, PRIORITY_RANK, byId, fmtDate, fmtMinutes, relativeDays, today } from '../lib/util';

export default function Board() {
  const { b, settings, reload } = useProject();
  const run = useAction();
  const toast = useToast();
  const [editing, setEditing] = useState<Task | 'new' | null>(null);
  const [newStatus, setNewStatus] = useState('todo');
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const [who, setWho] = useState('');
  const [q, setQ] = useState('');

  const members = useMemo(() => byId(b.members), [b.members]);
  const features = useMemo(() => byId(b.features), [b.features]);
  const active = b.sprints.find((s) => s.status === 'active');
  const scopeSprint = settings.board_scope === 'sprint';

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return b.tasks.filter((t) => {
      if (t.status === 'backlog') return false;
      if (scopeSprint && t.sprint_id !== active?.id) return false;
      if (who && (who === '-' ? t.assignee_id : t.assignee_id !== who)) return false;
      if (needle && !t.title.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [b.tasks, scopeSprint, active, who, q]);

  async function move(task: Task, status: string) {
    if (task.status === status) return;
    const col = settings.columns.find((c) => c.key === status);
    if (col && col.wip > 0) {
      const count = b.tasks.filter((t) => t.status === status && (!scopeSprint || t.sprint_id === active?.id)).length;
      if (count >= col.wip) {
        if (settings.enforce_wip) {
          toast(`Batas WIP kolom “${col.label}” (${col.wip}) sudah penuh. Selesaikan dulu tugas lain.`, true);
          return;
        }
        toast(`Perhatian: kolom “${col.label}” melewati batas WIP ${col.wip}.`);
      }
    }
    await run(() => api.post(`/tasks/${task.id}/move`, { status }));
    await reload();
  }

  if (scopeSprint && !active) {
    return (
      <>
        <Head onAdd={undefined} />
        <div className="card">
          <Empty
            title="Belum ada sprint aktif"
            body="Board Scrum menampilkan isi sprint yang sedang berjalan. Rencanakan sprint, masukkan tugas dari backlog, lalu mulai."
            action={
              <Link className="btn" to={`/p/${b.project.id}/sprint`}>
                Ke perencanaan sprint
              </Link>
            }
          />
        </div>
      </>
    );
  }

  return (
    <>
      <Head
        onAdd={() => {
          setNewStatus(settings.columns[0].key);
          setEditing('new');
        }}
        sub={active ? `${active.name} · ${fmtDate(active.start_date)} – ${fmtDate(active.end_date)}` : 'Semua pekerjaan yang sedang mengalir'}
      />

      <div className="row wrap" style={{ marginBottom: 16 }}>
        <input className="input sm" style={{ maxWidth: 260 }} placeholder="Cari tugas…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari tugas" />
        <select className="select sm" style={{ maxWidth: 220 }} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Filter penanggung jawab">
          <option value="">Semua anggota</option>
          <option value="-">Belum ditugaskan</option>
          {b.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        {settings.enforce_wip && <span className="badge orange">WIP ditegakkan</span>}
      </div>

      <div className="board">
        {settings.columns.map((col, ci) => {
          const items = visible
            .filter((t) => t.status === col.key)
            .sort((a, c) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[c.priority] || a.position - c.position);
          const over = col.wip > 0 && items.length > col.wip;
          const last = ci === settings.columns.length - 1;
          return (
            <section
              key={col.key}
              className={`col ${overCol === col.key ? 'drop' : ''}`}
              aria-label={col.label}
              onDragOver={(e) => {
                e.preventDefault();
                setOverCol(col.key);
              }}
              onDragLeave={() => setOverCol((c) => (c === col.key ? null : c))}
              onDrop={(e) => {
                e.preventDefault();
                setOverCol(null);
                const t = b.tasks.find((x) => x.id === dragId);
                setDragId(null);
                if (t) void move(t, col.key);
              }}
            >
              <div className="col-head">
                <h3>
                  {last && <Icon name="checkCircle" size={16} />}
                  {col.label}
                </h3>
                <span className={`col-count ${over ? 'over' : ''}`} title={col.wip ? `Batas WIP ${col.wip}` : undefined}>
                  {items.length}
                  {col.wip > 0 && `/${col.wip}`}
                </span>
              </div>
              {items.map((t) => {
                const a = t.assignee_id ? members.get(t.assignee_id) : undefined;
                const feat = t.feature_id ? features.get(t.feature_id) : undefined;
                const late = t.due_date && t.status !== 'done' && t.due_date.slice(0, 10) < today();
                return (
                  <div
                    key={t.id}
                    className={`tcard ${dragId === t.id ? 'dragging' : ''} ${t.blocked ? 'blocked' : ''}`}
                    draggable
                    onDragStart={() => setDragId(t.id)}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverCol(null);
                    }}
                    onClick={() => setEditing(t)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && setEditing(t)}
                    style={{ ['--c' as string]: undefined }}
                  >
                    <div className="row" style={{ alignItems: 'stretch' }}>
                      <span className={`prio p-${t.priority}`} style={{ background: 'var(--c)' }} title={`Prioritas ${PRIORITY_LABEL[t.priority]}`} />
                      <h4 className="grow">{t.title}</h4>
                    </div>
                    {feat && <span className="badge" style={{ alignSelf: 'flex-start' }}>{feat.title}</span>}
                    {t.blocked && (
                      <span className="badge red" style={{ alignSelf: 'flex-start' }}>
                        <Icon name="lock" size={12} /> {t.blocked_reason || 'Terhambat'}
                      </span>
                    )}
                    <div className="tcard-meta">
                      {t.points > 0 && <span className="badge gray">{t.points} poin</span>}
                      {t.estimate_minutes > 0 && <span>{fmtMinutes(t.estimate_minutes)}</span>}
                      {t.due_date && (
                        <span style={{ color: late ? 'var(--red)' : undefined }}>
                          <Icon name="calendar" size={12} style={{ verticalAlign: -1 }} /> {relativeDays(t.due_date.slice(0, 10))}
                        </span>
                      )}
                      <span className="grow" />
                      {a && <Avatar name={a.name} color={a.color} size={24} />}
                    </div>
                    <select
                      className="move-select"
                      value={t.status}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => void move(t, e.target.value)}
                      aria-label={`Pindahkan “${t.title}”`}
                    >
                      {settings.columns.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
              {items.length === 0 && <p className="muted small" style={{ padding: '6px 4px' }}>Kosong</p>}
              {ci === 0 && (
                <button
                  className="btn ghost sm"
                  onClick={() => {
                    setNewStatus(col.key);
                    setEditing('new');
                  }}
                >
                  <Icon name="plus" size={14} /> Tugas
                </button>
              )}
            </section>
          );
        })}
      </div>

      {editing && (
        <TaskModal
          task={editing === 'new' ? undefined : editing}
          defaults={{ status: newStatus, sprint_id: active?.id ?? null }}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function Head({ onAdd, sub }: { onAdd?: () => void; sub?: string }) {
  return (
    <div className="page-head">
      <div>
        <h1>
          <em>Board</em> kerja
        </h1>
        {sub && <p>{sub}</p>}
      </div>
      {onAdd && (
        <button className="btn" onClick={onAdd}>
          <Icon name="plus" size={18} /> Tugas baru
        </button>
      )}
    </div>
  );
}
