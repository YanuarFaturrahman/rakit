import { useCallback, useEffect, useState, type FormEvent } from 'react';
import * as api from '../lib/api';
import { useProject } from '../context';
import type { RetroItem, RetroKind } from '../lib/types';
import { Icon } from '../lib/icons';
import { Empty, useAction } from '../components/ui';
import { fmtDate } from '../lib/util';

const COLS: { kind: RetroKind; title: string; hint: string; color: string }[] = [
  { kind: 'went_well', title: 'Berjalan baik', hint: 'Apa yang perlu dipertahankan?', color: 'var(--green)' },
  { kind: 'improve', title: 'Perlu diperbaiki', hint: 'Apa yang menghambat atau mengganggu?', color: 'var(--orange)' },
  { kind: 'action', title: 'Tindak lanjut', hint: 'Langkah konkret untuk sprint berikutnya.', color: 'var(--primary)' },
];

export default function Retro() {
  const { b } = useProject();
  const run = useAction();
  const sprints = [...b.sprints].reverse();
  const pick = b.sprints.find((s) => s.status === 'completed') ?? b.sprints.find((s) => s.status === 'active') ?? b.sprints[0];
  const [sprintId, setSprintId] = useState(pick?.id ?? '');
  const [items, setItems] = useState<RetroItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (!sprintId) return;
    setItems(await api.get<RetroItem[]>(`/projects/${b.project.id}/retro?sprint_id=${sprintId}`));
    setLoaded(true);
  }, [b.project.id, sprintId]);

  useEffect(() => {
    setLoaded(false);
    void load().catch(() => setLoaded(true));
  }, [load]);

  if (b.sprints.length === 0) {
    return (
      <div className="card">
        <Empty title="Belum ada sprint" body="Retrospektif dicatat per sprint. Buat sprint lebih dulu." />
      </div>
    );
  }
  const sprint = b.sprints.find((s) => s.id === sprintId);
  const openActions = items.filter((i) => i.kind === 'action' && !i.done).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            <em>Retrospektif</em>
          </h1>
          <p>Belajar dari sprint yang lewat. Tambahkan catatan, beri suara pada yang paling penting, lalu ubah menjadi tindakan.</p>
        </div>
        <select className="select" style={{ maxWidth: 260 }} value={sprintId} onChange={(e) => setSprintId(e.target.value)} aria-label="Pilih sprint">
          {sprints.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {fmtDate(s.end_date.slice(0, 10))}
            </option>
          ))}
        </select>
      </div>
      {sprint && sprint.status !== 'completed' && (
        <div className="notice info" style={{ marginBottom: 16 }}>
          <Icon name="alert" size={18} />
          <span>{sprint.name} belum selesai. Anda tetap bisa mencatat lebih awal.</span>
        </div>
      )}
      {openActions > 0 && <p className="muted small" style={{ marginBottom: 12 }}>{openActions} tindak lanjut belum selesai.</p>}

      <div className="grid cols-3">
        {COLS.map((c) => (
          <section className="retro-col" key={c.kind} aria-label={c.title}>
            <div>
              <h2 className="section" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <i className="dot" style={{ ['--c' as string]: c.color }} /> {c.title}
              </h2>
              <p className="muted small">{c.hint}</p>
            </div>
            {!loaded && <p className="muted small">Memuat…</p>}
            {items
              .filter((i) => i.kind === c.kind)
              .map((i) => (
                <div className="retro-note" key={i.id}>
                  {c.kind === 'action' ? (
                    <label className={`check ${i.done ? 'done' : ''}`} style={{ flex: 1, alignItems: 'flex-start' }}>
                      <input
                        type="checkbox"
                        checked={i.done}
                        onChange={async (e) => {
                          await run(() => api.put(`/retro/${i.id}`, { done: e.target.checked }));
                          await load();
                        }}
                      />
                      <span>{i.body}</span>
                    </label>
                  ) : (
                    <p className="grow">{i.body}</p>
                  )}
                  <button
                    className="vote"
                    aria-label={`Beri suara, saat ini ${i.votes}`}
                    onClick={async () => {
                      await run(() => api.post(`/retro/${i.id}/vote`, {}));
                      await load();
                    }}
                  >
                    <Icon name="vote" size={14} />
                    {i.votes}
                  </button>
                  <button
                    className="icon-btn sm"
                    aria-label="Hapus catatan"
                    onClick={async () => {
                      await run(() => api.del(`/retro/${i.id}`));
                      await load();
                    }}
                  >
                    <Icon name="x" size={14} />
                  </button>
                </div>
              ))}
            <AddNote kind={c.kind} sprintId={sprintId} onAdded={load} />
          </section>
        ))}
      </div>
    </>
  );
}

function AddNote({ kind, sprintId, onAdded }: { kind: RetroKind; sprintId: string; onAdded: () => Promise<void> }) {
  const { b } = useProject();
  const run = useAction();
  const [text, setText] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const r = await run(() => api.post(`/projects/${b.project.id}/retro`, { sprint_id: sprintId, kind, body: text }));
    if (r) {
      setText('');
      await onAdded();
    }
  }
  return (
    <form className="row" onSubmit={submit}>
      <input className="input sm" placeholder="Tambah catatan…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Catatan baru" />
      <button className="btn sm" disabled={!text.trim()}>
        <Icon name="plus" size={14} />
        <span className="sr-only">Tambah</span>
      </button>
    </form>
  );
}
