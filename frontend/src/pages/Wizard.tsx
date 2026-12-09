import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '../lib/api';
import type { Methodology, Project, RoleKind } from '../lib/types';
import { Icon } from '../lib/icons';
import { Avatar, Field, Switch, useAction } from '../components/ui';
import {
  METHOD_PRESETS,
  ROLE_KIND_LABEL,
  ROLE_TEMPLATES,
  STARTERS,
  TEAM_COLORS,
  TEAM_FOCUS_IDEAS,
} from '../lib/templates';
import { addDays, makeProjectKey, today } from '../lib/util';

interface TeamDraft {
  uid: string;
  name: string;
  focus: string;
  color: string;
}
interface RoleDraft {
  uid: string;
  name: string;
  kind: RoleKind;
  color: string;
  responsibilities: string[];
}
interface MemberDraft {
  uid: string;
  name: string;
  email: string;
  teamUid: string;
  roleUid: string;
  capacity: number;
}

let counter = 0;
const uid = () => `d${++counter}`;
const STEPS = ['Dasar', 'Metodologi', 'Tim', 'Peran', 'Anggota', 'Fitur', 'Tinjau'];
const PALETTE = ['#6D3AE0', '#1FBF8F', '#3B6CF6', '#F5A524', '#F0568B', '#0EA5C6', '#8B5CF6', '#EF6C4D'];

export default function Wizard() {
  const nav = useNavigate();
  const run = useAction();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  // 1 · dasar
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false); // true bila pengguna mengetik kode sendiri
  const [description, setDescription] = useState('');
  const [start, setStart] = useState(today());
  const [target, setTarget] = useState(addDays(today(), 90));

  // 2 · metodologi
  const [method, setMethod] = useState<Methodology>('hybrid');
  const preset = METHOD_PRESETS.find((m) => m.key === method)!;
  const [sprintLen, setSprintLen] = useState(14);
  const [focus, setFocus] = useState(70);
  const [wip, setWip] = useState<boolean | null>(null);
  const enforceWip = wip ?? preset.settings.enforce_wip;

  // 3 · tim
  const [teams, setTeams] = useState<TeamDraft[]>([
    { uid: uid(), name: 'Tim Frontend', focus: 'Frontend', color: TEAM_COLORS[0] },
    { uid: uid(), name: 'Tim Backend', focus: 'Backend', color: TEAM_COLORS[1] },
  ]);

  // 4 · peran
  const [roles, setRoles] = useState<RoleDraft[]>(() =>
    ['Product Owner', 'Scrum Master', 'Frontend Engineer', 'Backend Engineer', 'QA Engineer'].map((n) => {
      const t = ROLE_TEMPLATES.find((r) => r.name === n)!;
      return { uid: uid(), name: t.name, kind: t.kind, color: t.color, responsibilities: [...t.responsibilities] };
    }),
  );
  const [openRole, setOpenRole] = useState<string | null>(null);

  // 5 · anggota
  const [members, setMembers] = useState<MemberDraft[]>([]);

  // 6 · fitur
  const [starterKey, setStarterKey] = useState('web');
  const starter = STARTERS.find((s) => s.key === starterKey)!;

  const setTeamCount = (n: number) => {
    const count = Math.max(1, Math.min(8, n));
    setTeams((ts) => {
      if (count < ts.length) return ts.slice(0, count);
      const extra = Array.from({ length: count - ts.length }, (_, i) => {
        const idx = ts.length + i;
        const f = TEAM_FOCUS_IDEAS[idx % TEAM_FOCUS_IDEAS.length];
        return { uid: uid(), name: `Tim ${f}`, focus: f, color: TEAM_COLORS[idx % TEAM_COLORS.length] };
      });
      return [...ts, ...extra];
    });
  };

  const errors = useMemo(() => {
    const e: Record<number, string> = {};
    if (!name.trim()) e[0] = 'Nama proyek wajib diisi.';
    else if (start && target && target < start) e[0] = 'Target rilis tidak boleh sebelum tanggal mulai.';
    if (teams.some((t) => !t.name.trim())) e[2] = 'Setiap tim harus punya nama.';
    if (roles.some((r) => !r.name.trim())) e[3] = 'Setiap peran harus punya nama.';
    if (members.some((m) => !m.name.trim())) e[4] = 'Setiap anggota harus punya nama.';
    return e;
  }, [name, start, target, teams, roles, members]);

  const firstBad = Object.keys(errors).map(Number)[0];
  const canNext = errors[step] === undefined;

  async function create() {
    if (firstBad !== undefined) {
      setStep(firstBad);
      return;
    }
    setBusy(true);
    const teamIndex = (u: string) => teams.findIndex((t) => t.uid === u);
    const roleIndex = (u: string) => roles.findIndex((r) => r.uid === u);
    const features = starter.features.map((f) => {
      const ti = f.focus ? teams.findIndex((t) => t.focus.toLowerCase() === f.focus!.toLowerCase()) : -1;
      return {
        title: f.title,
        description: f.description,
        priority: f.priority,
        team_index: ti >= 0 ? ti : undefined,
        items: f.items,
      };
    });
    const p = await run(() =>
      api.post<Project>('/projects', {
        name,
        key,
        description,
        start_date: start || null,
        target_date: target || null,
        methodology: method,
        sprint_length_days: sprintLen,
        focus_factor: focus / 100,
        settings: { ...preset.settings, enforce_wip: enforceWip },
        teams: teams.map((t) => ({ name: t.name, focus: t.focus, color: t.color })),
        roles: roles.map((r) => ({ name: r.name, kind: r.kind, color: r.color, responsibilities: r.responsibilities.filter((x) => x.trim()) })),
        members: members.map((m) => ({
          name: m.name,
          email: m.email,
          team_index: m.teamUid ? teamIndex(m.teamUid) : undefined,
          role_index: m.roleUid ? roleIndex(m.roleUid) : undefined,
          capacity_hours: m.capacity,
        })),
        features,
      }),
    );
    setBusy(false);
    if (p) nav(`/p/${p.id}`);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            Proyek <em>baru</em>
          </h1>
          <p>Semua bisa diubah lagi nanti, jadi tidak perlu sempurna sekarang.</p>
        </div>
      </div>

      <div className="stepper" role="list">
        {STEPS.map((s, i) => (
          <button
            key={s}
            role="listitem"
            className={`step-pill ${i === step ? 'on' : ''} ${i < step ? 'done' : ''}`}
            style={{ border: undefined, cursor: 'pointer' }}
            onClick={() => (i <= step || canNext ? setStep(i) : undefined)}
          >
            <i>{i < step ? <Icon name="check" size={13} /> : i + 1}</i>
            {s}
          </button>
        ))}
      </div>

      {/* ───────── 1. dasar ───────── */}
      {step === 0 && (
        <div className="card stack">
          <div className="form-grid two">
            <Field label="Nama proyek">
              <input
                className="input"
                value={name}
                onChange={(e) => {
                  const v = e.target.value;
                  setName(v);
                  if (!keyTouched) setKey(makeProjectKey(v));
                }}
                placeholder="mis. Aplikasi Kasir Warung"
                autoFocus
              />
            </Field>
            <Field
              label="Kode singkat"
              hint={keyTouched ? 'Diatur manual. Kosongkan untuk kembali otomatis.' : 'Dibuat otomatis dari nama proyek, boleh diubah.'}
            >
              <input
                className="input"
                value={key}
                maxLength={6}
                onChange={(e) => {
                  const v = e.target.value.toUpperCase();
                  setKey(v);
                  // dikosongkan → kembali otomatis mengikuti nama proyek
                  if (v === '') {
                    setKeyTouched(false);
                    setKey(makeProjectKey(name));
                  } else setKeyTouched(true);
                }}
                placeholder="KSR"
              />
            </Field>
          </div>
          <Field label="Deskripsi">
            <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Apa yang dibangun dan untuk siapa?" />
          </Field>
          <div className="form-grid two">
            <Field label="Tanggal mulai">
              <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Target rilis">
              <input className="input" type="date" value={target} onChange={(e) => setTarget(e.target.value)} />
            </Field>
          </div>
        </div>
      )}

      {/* ───────── 2. metodologi ───────── */}
      {step === 1 && (
        <div className="stack">
          <div className="grid cols-3">
            {METHOD_PRESETS.map((m) => (
              <button key={m.key} className={`choice ${m.key === method ? 'on' : ''}`} onClick={() => setMethod(m.key)} aria-pressed={m.key === method}>
                <h3>{m.title}</h3>
                <span className="muted small">{m.tagline}</span>
                <ul>
                  {m.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </button>
            ))}
          </div>
          <div className="card stack">
            <div className="form-grid two">
              <Field label="Panjang sprint" hint="Umumnya 1–4 minggu.">
                <select className="select" value={sprintLen} onChange={(e) => setSprintLen(Number(e.target.value))}>
                  {[7, 10, 14, 21, 28].map((d) => (
                    <option key={d} value={d}>
                      {d} hari ({d / 7 === Math.floor(d / 7) ? `${d / 7} minggu` : `${(d / 7).toFixed(1)} minggu`})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`Faktor fokus: ${focus}%`} hint="Porsi jam kerja yang benar-benar untuk pengerjaan. Sisanya rapat, review, gangguan.">
                <input type="range" min={40} max={100} step={5} value={focus} onChange={(e) => setFocus(Number(e.target.value))} />
              </Field>
            </div>
            <div className="row between">
              <div>
                <b>Tegakkan batas WIP</b>
                <p className="hint">Board menolak memindahkan tugas ke kolom yang sudah penuh.</p>
              </div>
              <Switch checked={enforceWip} onChange={setWip} label="Tegakkan batas WIP" />
            </div>
          </div>
        </div>
      )}

      {/* ───────── 3. tim ───────── */}
      {step === 2 && (
        <div className="stack">
          <div className="card row between wrap">
            <div>
              <h2 className="section">Berapa tim yang terlibat?</h2>
              <p className="muted small">Tim kecil lebih lincah; pecah bila anggota melebihi sekitar 9 orang.</p>
            </div>
            <div className="counter" role="group" aria-label="Jumlah tim">
              <button onClick={() => setTeamCount(teams.length - 1)} aria-label="Kurangi tim">−</button>
              <output>{teams.length}</output>
              <button onClick={() => setTeamCount(teams.length + 1)} aria-label="Tambah tim">+</button>
            </div>
          </div>
          <div className="grid cols-2">
            {teams.map((t, i) => (
              <div className="card stack" key={t.uid} style={{ borderTop: `4px solid ${t.color}` }}>
                <div className="form-grid two">
                  <Field label={`Nama tim ${i + 1}`}>
                    <input className="input" value={t.name} onChange={(e) => setTeams(teams.map((x) => (x.uid === t.uid ? { ...x, name: e.target.value } : x)))} />
                  </Field>
                  <Field label="Fokus">
                    <input className="input" list="focus-ideas" value={t.focus} onChange={(e) => setTeams(teams.map((x) => (x.uid === t.uid ? { ...x, focus: e.target.value } : x)))} />
                  </Field>
                </div>
                <div className="row wrap" role="radiogroup" aria-label="Warna tim">
                  {TEAM_COLORS.map((c) => (
                    <button
                      key={c}
                      role="radio"
                      aria-checked={c === t.color}
                      aria-label={`Warna ${c}`}
                      onClick={() => setTeams(teams.map((x) => (x.uid === t.uid ? { ...x, color: c } : x)))}
                      style={{ width: 28, height: 28, borderRadius: '50%', background: c, border: c === t.color ? '3px solid var(--ink)' : '3px solid transparent' }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <datalist id="focus-ideas">
            {TEAM_FOCUS_IDEAS.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </div>
      )}

      {/* ───────── 4. peran ───────── */}
      {step === 3 && (
        <div className="grid split-even" style={{ alignItems: 'start' }}>
          <div className="card stack">
            <div>
              <h2 className="section">Pilih peran</h2>
              <p className="muted small">Ketuk untuk menambah atau mencabut. Job desk bisa diubah di kolom sebelah.</p>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              {ROLE_TEMPLATES.map((t) => {
                const picked = roles.find((r) => r.name === t.name);
                return (
                  <button
                    key={t.name}
                    className={`role-pick ${picked ? 'on' : ''}`}
                    aria-pressed={!!picked}
                    onClick={() => {
                      if (picked) {
                        setRoles(roles.filter((r) => r.uid !== picked.uid));
                        setMembers(members.map((m) => (m.roleUid === picked.uid ? { ...m, roleUid: '' } : m)));
                      } else {
                        const d = { uid: uid(), name: t.name, kind: t.kind, color: t.color, responsibilities: [...t.responsibilities] };
                        setRoles([...roles, d]);
                        setOpenRole(d.uid);
                      }
                    }}
                  >
                    <span className="rp-check">{picked && <Icon name="check" size={14} />}</span>
                    <span>
                      <b>{t.name}</b>
                      <br />
                      <span className="muted small">{t.summary}</span>
                    </span>
                  </button>
                );
              })}
              <button
                className="btn soft"
                onClick={() => {
                  const d = { uid: uid(), name: 'Peran baru', kind: 'developer' as RoleKind, color: PALETTE[roles.length % PALETTE.length], responsibilities: [''] };
                  setRoles([...roles, d]);
                  setOpenRole(d.uid);
                }}
              >
                <Icon name="plus" size={16} /> Peran kustom
              </button>
            </div>
          </div>

          <div className="stack">
            {roles.length === 0 && (
              <div className="card muted">Belum ada peran. Pilih minimal satu di sebelah kiri.</div>
            )}
            {roles.map((r) => {
              const open = openRole === r.uid;
              return (
                <div className="card" key={r.uid} style={{ borderLeft: `5px solid ${r.color}` }}>
                  <button
                    onClick={() => setOpenRole(open ? null : r.uid)}
                    className="row between"
                    style={{ width: '100%', background: 'none', border: 0, padding: 0, textAlign: 'left' }}
                    aria-expanded={open}
                  >
                    <span>
                      <b>{r.name || 'Tanpa nama'}</b>
                      <br />
                      <span className="muted small">
                        {ROLE_KIND_LABEL[r.kind]} · {r.responsibilities.filter((x) => x.trim()).length} job desk
                      </span>
                    </span>
                    <Icon name={open ? 'chevronDown' : 'chevronRight'} size={18} />
                  </button>
                  {open && (
                    <div className="stack" style={{ marginTop: 14 }}>
                      <div className="form-grid two">
                        <Field label="Nama peran">
                          <input className="input" value={r.name} onChange={(e) => setRoles(roles.map((x) => (x.uid === r.uid ? { ...x, name: e.target.value } : x)))} />
                        </Field>
                        <Field label="Jenis dalam Scrum">
                          <select className="select" value={r.kind} onChange={(e) => setRoles(roles.map((x) => (x.uid === r.uid ? { ...x, kind: e.target.value as RoleKind } : x)))}>
                            {(Object.keys(ROLE_KIND_LABEL) as RoleKind[]).map((k) => (
                              <option key={k} value={k}>
                                {ROLE_KIND_LABEL[k]}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                      <span className="label">Job desk</span>
                      {r.responsibilities.map((line, i) => (
                        <div className="row" key={i}>
                          <input
                            className="input sm"
                            value={line}
                            onChange={(e) =>
                              setRoles(roles.map((x) => (x.uid === r.uid ? { ...x, responsibilities: x.responsibilities.map((l, j) => (j === i ? e.target.value : l)) } : x)))
                            }
                            aria-label={`Job desk ${i + 1}`}
                          />
                          <button
                            className="icon-btn sm"
                            aria-label="Hapus job desk"
                            onClick={() => setRoles(roles.map((x) => (x.uid === r.uid ? { ...x, responsibilities: x.responsibilities.filter((_, j) => j !== i) } : x)))}
                          >
                            <Icon name="x" size={15} />
                          </button>
                        </div>
                      ))}
                      <div className="row">
                        <button className="btn soft sm" onClick={() => setRoles(roles.map((x) => (x.uid === r.uid ? { ...x, responsibilities: [...x.responsibilities, ''] } : x)))}>
                          <Icon name="plus" size={14} /> Tambah job desk
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ───────── 5. anggota ───────── */}
      {step === 4 && (
        <div className="stack">
          <div className="card row between wrap">
            <div>
              <h2 className="section">Siapa saja anggotanya?</h2>
              <p className="muted small">Boleh dikosongkan dan diisi nanti. Kapasitas dipakai untuk menghitung beban sprint.</p>
            </div>
            <button
              className="btn soft"
              onClick={() => setMembers([...members, { uid: uid(), name: '', email: '', teamUid: teams[0]?.uid ?? '', roleUid: '', capacity: 30 }])}
            >
              <Icon name="plus" size={16} /> Tambah anggota
            </button>
          </div>
          {members.length === 0 && <div className="card muted">Belum ada anggota.</div>}
          {members.map((m, i) => (
            <div className="card stack" key={m.uid}>
              <div className="row">
                <Avatar name={m.name || '?'} color={PALETTE[i % PALETTE.length]} />
                <input
                  className="input"
                  placeholder="Nama anggota"
                  value={m.name}
                  onChange={(e) => setMembers(members.map((x) => (x.uid === m.uid ? { ...x, name: e.target.value } : x)))}
                  aria-label="Nama anggota"
                />
                <button className="icon-btn" aria-label="Hapus anggota" onClick={() => setMembers(members.filter((x) => x.uid !== m.uid))}>
                  <Icon name="trash" size={18} />
                </button>
              </div>
              <div className="form-grid two">
                <Field label="Tim">
                  <select className="select" value={m.teamUid} onChange={(e) => setMembers(members.map((x) => (x.uid === m.uid ? { ...x, teamUid: e.target.value } : x)))}>
                    <option value="">Tanpa tim</option>
                    {teams.map((t) => (
                      <option key={t.uid} value={t.uid}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Peran">
                  <select className="select" value={m.roleUid} onChange={(e) => setMembers(members.map((x) => (x.uid === m.uid ? { ...x, roleUid: e.target.value } : x)))}>
                    <option value="">Tanpa peran</option>
                    {roles.map((r) => (
                      <option key={r.uid} value={r.uid}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Email (opsional)">
                  <input className="input" type="email" value={m.email} onChange={(e) => setMembers(members.map((x) => (x.uid === m.uid ? { ...x, email: e.target.value } : x)))} />
                </Field>
                <Field label={`Kapasitas: ${m.capacity} jam/minggu`}>
                  <input type="range" min={4} max={60} step={2} value={m.capacity} onChange={(e) => setMembers(members.map((x) => (x.uid === m.uid ? { ...x, capacity: Number(e.target.value) } : x)))} />
                </Field>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ───────── 6. fitur ───────── */}
      {step === 5 && (
        <div className="stack">
          <p className="muted">Mau mulai dari daftar fitur contoh? Setiap fitur sudah punya checklist yang bisa dicentang. Semuanya bisa diedit atau dihapus.</p>
          <div className="grid cols-4">
            {STARTERS.map((s) => (
              <button key={s.key} className={`choice ${s.key === starterKey ? 'on' : ''}`} onClick={() => setStarterKey(s.key)} aria-pressed={s.key === starterKey}>
                <h3>{s.title}</h3>
                <span className="muted small">{s.hint}</span>
                <span className="badge gray" style={{ alignSelf: 'flex-start' }}>
                  {s.features.length} fitur
                </span>
              </button>
            ))}
          </div>
          {starter.features.length > 0 && (
            <div className="card">
              {starter.features.map((f) => (
                <div className="list-row" key={f.title}>
                  <div className="grow">
                    <b>{f.title}</b>
                    <p className="muted small">{f.items.length} item checklist</p>
                  </div>
                  <span className="badge">{f.priority}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ───────── 7. tinjau ───────── */}
      {step === 6 && (
        <div className="grid split-even" style={{ alignItems: 'start' }}>
          <div className="card stack">
            <h2 className="section">{name || 'Tanpa nama'}</h2>
            <p className="muted small">{description || 'Tanpa deskripsi.'}</p>
            <div className="divider" style={{ margin: 0 }} />
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 16px' }}>
              <dt className="muted">Metodologi</dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>{preset.title}</dd>
              <dt className="muted">Sprint</dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>{sprintLen} hari · fokus {focus}%</dd>
              <dt className="muted">Batas WIP</dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>{enforceWip ? 'Ditegakkan' : 'Hanya peringatan'}</dd>
              <dt className="muted">Jadwal</dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>
                {start || '—'} → {target || '—'}
              </dd>
              <dt className="muted">Fitur awal</dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>{starter.features.length}</dd>
            </dl>
          </div>
          <div className="card stack">
            <h2 className="section">{teams.length} tim · {roles.length} peran · {members.length} anggota</h2>
            {teams.map((t) => (
              <div className="row" key={t.uid}>
                <i className="dot" style={{ ['--c' as string]: t.color }} />
                <b className="grow">{t.name}</b>
                <span className="muted small">{members.filter((m) => m.teamUid === t.uid).length} anggota</span>
              </div>
            ))}
            <div className="row wrap">
              {roles.map((r) => (
                <span className="badge" key={r.uid} style={{ background: `${r.color}22`, color: r.color }}>
                  {r.name}
                </span>
              ))}
            </div>
            <div className="notice info">
              <Icon name="calendar" size={18} />
              <span>Sprint 1 dibuat otomatis lengkap dengan jadwal planning, review, dan retrospektif.</span>
            </div>
          </div>
        </div>
      )}

      {errors[step] && (
        <p className="error-text" role="alert" style={{ marginTop: 14 }}>
          {errors[step]}
        </p>
      )}

      <div className="wizard-foot">
        <button className="btn ghost" onClick={() => (step === 0 ? nav('/') : setStep(step - 1))}>
          {step === 0 ? 'Batal' : 'Kembali'}
        </button>
        {step < STEPS.length - 1 ? (
          <button className="btn" disabled={!canNext} onClick={() => setStep(step + 1)}>
            Lanjut <Icon name="arrowRight" size={16} />
          </button>
        ) : (
          <button className="btn" disabled={busy} onClick={create}>
            {busy ? 'Membuat…' : 'Buat proyek'}
          </button>
        )}
      </div>
    </>
  );
}
