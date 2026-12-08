import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '../lib/api';
import { useProject } from '../context';
import type { Column, Methodology, Settings } from '../lib/types';
import { Icon } from '../lib/icons';
import { Confirm, Empty, Field, Switch, useAction } from '../components/ui';
import { METHOD_PRESETS } from '../lib/templates';
import { slug } from '../lib/util';

const CEREMONY_LABEL: Record<keyof Settings['ceremonies'], string> = {
  daily: 'Daily scrum',
  planning: 'Sprint planning',
  review: 'Sprint review',
  retro: 'Retrospektif',
};

export default function SettingsPage() {
  const { b, settings, reload } = useProject();
  const run = useAction();
  const nav = useNavigate();
  const p = b.project;

  const [name, setName] = useState(p.name);
  const [key, setKey] = useState(p.key);
  const [description, setDescription] = useState(p.description);
  const [status, setStatus] = useState(p.status);
  const [start, setStart] = useState(p.start_date?.slice(0, 10) ?? '');
  const [target, setTarget] = useState(p.target_date?.slice(0, 10) ?? '');
  const [method, setMethod] = useState<Methodology>(p.methodology);
  const [sprintLen, setSprintLen] = useState(p.sprint_length_days);
  const [focus, setFocus] = useState(Math.round(p.focus_factor * 100));
  const [s, setS] = useState<Settings>(settings);
  const [del, setDel] = useState(false);
  const [busy, setBusy] = useState(false);

  const cols = s.columns;
  const setCols = (columns: Column[]) => setS({ ...s, columns });
  const badTarget = !!start && !!target && target < start;

  function applyPreset(m: Methodology) {
    setMethod(m);
    const preset = METHOD_PRESETS.find((x) => x.key === m)!;
    setS({ ...preset.settings, dod: s.dod });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (badTarget) return;
    setBusy(true);
    const r = await run(
      () =>
        api.put(`/projects/${p.id}`, {
          name,
          key,
          description,
          status,
          start_date: start || null,
          target_date: target || null,
          methodology: method,
          sprint_length_days: sprintLen,
          focus_factor: focus / 100,
          settings: { ...s, dod: s.dod.filter((d) => d.trim()), columns: cols.filter((c) => c.label.trim()) },
        }),
      'Pengaturan disimpan',
    );
    setBusy(false);
    if (r) await reload();
  }

  // Anggota yang diundang tidak boleh mengubah pengaturan atau menghapus proyek.
  if (b.my_role !== 'owner')
    return (
      <>
        <div className="page-head">
          <div>
            <h1>
              <em>Pengaturan</em> proyek
            </h1>
          </div>
        </div>
        <div className="card">
          <Empty title="Hanya untuk pemilik proyek" body="Pengaturan proyek hanya bisa diubah oleh pemilik proyek. Anda tetap bisa mengerjakan tugas, fitur, sprint, dan catatan waktu." />
        </div>
      </>
    );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            <em>Pengaturan</em> proyek
          </h1>
          <p>Nama, jadwal, cara kerja, kolom board, dan definition of done.</p>
        </div>
      </div>

      <form className="stack" style={{ gap: 20 }} onSubmit={save}>
        <section className="card stack">
          <h2 className="section">Umum</h2>
          <div className="form-grid two">
            <Field label="Nama proyek">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="Kode singkat">
              <input className="input" value={key} maxLength={6} onChange={(e) => setKey(e.target.value.toUpperCase())} />
            </Field>
          </div>
          <Field label="Deskripsi">
            <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className="form-grid two">
            <Field label="Mulai">
              <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Target rilis">
              <input className="input" type="date" value={target} onChange={(e) => setTarget(e.target.value)} />
            </Field>
            <Field label="Status">
              <select className="select" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                <option value="active">Aktif</option>
                <option value="paused">Dijeda</option>
                <option value="archived">Diarsipkan</option>
              </select>
            </Field>
          </div>
          {badTarget && <p className="error-text">Target rilis tidak boleh sebelum tanggal mulai.</p>}
        </section>

        <section className="card stack">
          <h2 className="section">Metodologi</h2>
          <div className="grid cols-3">
            {METHOD_PRESETS.map((m) => (
              <button type="button" key={m.key} className={`choice ${method === m.key ? 'on' : ''}`} onClick={() => applyPreset(m.key)} aria-pressed={method === m.key}>
                <h3>{m.title}</h3>
                <span className="muted small">{m.tagline}</span>
              </button>
            ))}
          </div>
          <p className="hint">Memilih preset mengganti kolom board dan seremoni dengan bawaan preset tersebut; definition of done tetap. Anda tetap bisa menyesuaikan di bawah.</p>
          <div className="form-grid two">
            <Field label="Panjang sprint (hari)">
              <input className="input" type="number" min={3} max={42} value={sprintLen} onChange={(e) => setSprintLen(Number(e.target.value))} />
            </Field>
            <Field label={`Faktor fokus: ${focus}%`}>
              <input type="range" min={40} max={100} step={5} value={focus} onChange={(e) => setFocus(Number(e.target.value))} />
            </Field>
          </div>
          <div className="row between">
            <div>
              <b>Tegakkan batas WIP</b>
              <p className="hint">Jika aktif, tugas tidak bisa dipindah ke kolom yang sudah penuh.</p>
            </div>
            <Switch checked={s.enforce_wip} onChange={(v) => setS({ ...s, enforce_wip: v })} label="Tegakkan batas WIP" />
          </div>
          <Field label="Isi board">
            <select className="select" value={s.board_scope} onChange={(e) => setS({ ...s, board_scope: e.target.value as Settings['board_scope'] })}>
              <option value="sprint">Hanya sprint aktif (Scrum)</option>
              <option value="all">Semua pekerjaan berjalan (Kanban)</option>
            </select>
          </Field>
        </section>

        <section className="card stack">
          <h2 className="section">Kolom board</h2>
          <p className="hint">Urutan kiri ke kanan. Kolom terakhir selalu “Selesai” dan tidak bisa dihapus. Batas WIP 0 berarti tanpa batas.</p>
          {cols.map((c, i) => {
            const last = i === cols.length - 1;
            return (
              <div className="row wrap" key={c.key}>
                <input className="input sm" style={{ flex: '2 1 160px' }} value={c.label} onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label={`Nama kolom ${i + 1}`} />
                <label className="row small" style={{ gap: 6 }}>
                  WIP
                  <input
                    className="input sm"
                    style={{ width: 76 }}
                    type="number"
                    min={0}
                    max={99}
                    value={c.wip}
                    disabled={last}
                    onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, wip: Math.max(0, Number(e.target.value)) } : x)))}
                  />
                </label>
                <button
                  type="button"
                  className="icon-btn sm"
                  disabled={i === 0 || last}
                  aria-label="Geser ke kiri"
                  onClick={() => {
                    const n = [...cols];
                    [n[i - 1], n[i]] = [n[i], n[i - 1]];
                    setCols(n);
                  }}
                >
                  <Icon name="chevronLeft" size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  disabled={i >= cols.length - 2}
                  aria-label="Geser ke kanan"
                  onClick={() => {
                    const n = [...cols];
                    [n[i + 1], n[i]] = [n[i], n[i + 1]];
                    setCols(n);
                  }}
                >
                  <Icon name="chevronRight" size={14} />
                </button>
                <button type="button" className="icon-btn sm" disabled={last || cols.length <= 2} aria-label="Hapus kolom" onClick={() => setCols(cols.filter((_, j) => j !== i))}>
                  <Icon name="trash" size={14} />
                </button>
              </div>
            );
          })}
          <div>
            <button
              type="button"
              className="btn soft sm"
              onClick={() => {
                let k = slug(`kolom ${cols.length}`);
                while (cols.some((c) => c.key === k)) k += '_';
                const n = [...cols];
                n.splice(cols.length - 1, 0, { key: k, label: 'Kolom baru', wip: 0 });
                setCols(n);
              }}
            >
              <Icon name="plus" size={14} /> Tambah kolom
            </button>
          </div>
          <p className="hint">Menghapus kolom yang masih berisi tugas membuat tugas itu tidak tampil di board sampai dipindahkan lewat tugasnya.</p>
        </section>

        <section className="card stack">
          <h2 className="section">Seremoni</h2>
          <div className="row between">
            <div>
              <b>Jadwalkan otomatis</b>
              <p className="hint">Planning di awal sprint, review dan retrospektif di akhir, saat sprint dibuat.</p>
            </div>
            <Switch checked={s.auto_ceremonies} onChange={(v) => setS({ ...s, auto_ceremonies: v })} label="Jadwalkan seremoni otomatis" />
          </div>
          {(Object.keys(CEREMONY_LABEL) as (keyof Settings['ceremonies'])[]).map((k) => {
            const c = s.ceremonies[k];
            return (
              <div className="row wrap" key={k}>
                <span style={{ flex: '1 1 140px', fontWeight: 700 }}>{CEREMONY_LABEL[k]}</span>
                <input className="input sm" style={{ width: 110 }} type="time" value={c.time} onChange={(e) => setS({ ...s, ceremonies: { ...s.ceremonies, [k]: { ...c, time: e.target.value } } })} aria-label={`Jam ${CEREMONY_LABEL[k]}`} />
                <label className="row small" style={{ gap: 6 }}>
                  <input className="input sm" style={{ width: 80 }} type="number" min={5} step={5} value={c.duration} onChange={(e) => setS({ ...s, ceremonies: { ...s.ceremonies, [k]: { ...c, duration: Number(e.target.value) } } })} aria-label={`Durasi ${CEREMONY_LABEL[k]}`} />
                  menit
                </label>
                <Switch checked={c.on} onChange={(v) => setS({ ...s, ceremonies: { ...s.ceremonies, [k]: { ...c, on: v } } })} label={`Aktifkan ${CEREMONY_LABEL[k]}`} />
              </div>
            );
          })}
        </section>

        <section className="card stack">
          <h2 className="section">Definition of Done</h2>
          <p className="hint">Syarat yang disepakati tim sebelum tugas boleh dipindah ke “Selesai”.</p>
          {s.dod.map((d, i) => (
            <div className="row" key={i}>
              <input className="input sm" value={d} onChange={(e) => setS({ ...s, dod: s.dod.map((x, j) => (j === i ? e.target.value : x)) })} aria-label={`Kriteria ${i + 1}`} />
              <button type="button" className="icon-btn sm" aria-label="Hapus kriteria" onClick={() => setS({ ...s, dod: s.dod.filter((_, j) => j !== i) })}>
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
          <div>
            <button type="button" className="btn soft sm" onClick={() => setS({ ...s, dod: [...s.dod, ''] })}>
              <Icon name="plus" size={14} /> Tambah kriteria
            </button>
          </div>
        </section>

        <div className="row between wrap">
          <button type="button" className="btn danger" onClick={() => setDel(true)}>
            <Icon name="trash" size={16} /> Hapus proyek
          </button>
          <button className="btn" disabled={busy || badTarget || !name.trim()}>
            {busy ? 'Menyimpan…' : 'Simpan perubahan'}
          </button>
        </div>
      </form>

      {del && (
        <Confirm
          title="Hapus proyek?"
          body={`“${p.name}” beserta seluruh tim, fitur, tugas, sprint, dan catatan waktunya akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.`}
          confirmLabel="Hapus proyek"
          onClose={() => setDel(false)}
          onConfirm={async () => {
            const r = await run(() => api.del(`/projects/${p.id}`));
            if (r) nav('/');
          }}
        />
      )}
    </>
  );
}
