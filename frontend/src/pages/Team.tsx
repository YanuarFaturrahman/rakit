import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '../lib/api';
import { useAuth, useProject } from '../context';
import type { AccessInfo, AccessPerson, InviteResult, Member, Role, RoleKind, Team as TeamT } from '../lib/types';
import { Icon } from '../lib/icons';
import { Avatar, Confirm, Empty, Field, Modal, Progress, useAction, useToast } from '../components/ui';
import { ROLE_KIND_LABEL, ROLE_TEMPLATES, TEAM_COLORS } from '../lib/templates';
import { byId, fmtDate, fmtMinutes, sprintCapacityMinutes, sum } from '../lib/util';

export default function Team() {
  const { b, reload } = useProject();
  const run = useAction();
  const nav = useNavigate();
  const { user } = useAuth();
  const isOwner = b.my_role === 'owner';
  const [tab, setTab] = useState<'tim' | 'peran' | 'anggota' | 'akses' | 'beban'>('tim');
  const [access, setAccess] = useState<AccessInfo | null>(null);
  const [invite, setInvite] = useState<{ member?: Member } | null>(null);
  const [sent, setSent] = useState<InviteResult | null>(null);
  const [removing, setRemoving] = useState<AccessPerson | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [teamEdit, setTeamEdit] = useState<TeamT | 'new' | null>(null);
  const [roleEdit, setRoleEdit] = useState<Role | 'new' | null>(null);
  const [memEdit, setMemEdit] = useState<Member | 'new' | null>(null);
  const [del, setDel] = useState<{ title: string; body: string; path: string } | null>(null);

  const loadAccess = useCallback(async () => {
    try {
      setAccess(await api.get<AccessInfo>(`/projects/${b.project.id}/access`));
    } catch {
      /* daftar akses opsional; halaman tetap bisa dipakai tanpanya */
    }
  }, [b.project.id]);
  useEffect(() => {
    void loadAccess();
  }, [loadAccess]);

  const teams = useMemo(() => byId(b.teams), [b.teams]);
  const roles = useMemo(() => byId(b.roles), [b.roles]);
  const active = b.sprints.find((s) => s.status === 'active') ?? b.sprints.find((s) => s.status === 'planned');

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            Tim &amp; <em>peran</em>
          </h1>
          <p>
            {b.teams.length} tim, {b.roles.length} peran, {b.members.length} anggota. Peran menjelaskan tanggung jawab; tim menjelaskan siapa mengerjakan apa.
          </p>
        </div>
        <div className="row wrap">
          {isOwner && tab !== 'beban' && (
            <button className="btn soft" onClick={() => setInvite({})}>
              <Icon name="users" size={18} /> Undang
            </button>
          )}
          {tab !== 'beban' && tab !== 'akses' && (
            <button className="btn" onClick={() => (tab === 'tim' ? setTeamEdit('new') : tab === 'peran' ? setRoleEdit('new') : setMemEdit('new'))}>
              <Icon name="plus" size={18} /> {tab === 'tim' ? 'Tim' : tab === 'peran' ? 'Peran' : 'Anggota'}
            </button>
          )}
        </div>
      </div>

      <div className="pill-tabs" role="tablist" style={{ marginBottom: 18 }}>
        {(
          [
            ['tim', 'Tim'],
            ['peran', 'Peran & job desk'],
            ['anggota', 'Anggota'],
            ['akses', 'Akses & undangan'],
            ['beban', 'Beban kerja'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'tim' && (
        <div className="grid cols-3">
          {b.teams.length === 0 && <div className="card"><Empty title="Belum ada tim" body="Buat tim agar fitur bisa diserahkan ke kelompok tertentu." /></div>}
          {b.teams.map((t) => {
            const mem = b.members.filter((m) => m.team_id === t.id);
            const feats = b.features.filter((f) => f.team_id === t.id);
            const done = feats.filter((f) => f.status === 'done').length;
            return (
              <article className="card stack" key={t.id} style={{ borderTop: `5px solid ${t.color}` }}>
                <div className="row between">
                  <div>
                    <h3 style={{ fontWeight: 800, fontSize: 17 }}>{t.name}</h3>
                    <span className="muted small">{t.focus || 'Tanpa fokus khusus'}</span>
                  </div>
                  <div className="row">
                    <button className="icon-btn sm" aria-label="Ubah tim" onClick={() => setTeamEdit(t)}>
                      <Icon name="edit" size={15} />
                    </button>
                    <button
                      className="icon-btn sm"
                      aria-label="Hapus tim"
                      onClick={() => setDel({ title: 'Hapus tim?', body: `${t.name} dihapus. Anggota dan fitur tetap ada, hanya tidak terhubung ke tim.`, path: `/teams/${t.id}` })}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                </div>
                <div className="row wrap">
                  {mem.length === 0 ? <span className="muted small">Belum ada anggota</span> : mem.map((m) => <Avatar key={m.id} name={m.name} color={m.color} />)}
                </div>
                <div>
                  <div className="row between small" style={{ marginBottom: 4 }}>
                    <b>Fitur</b>
                    <span className="muted tnum">
                      {done}/{feats.length}
                    </span>
                  </div>
                  <Progress pct={feats.length ? (done / feats.length) * 100 : 0} color={t.color} />
                </div>
              </article>
            );
          })}
        </div>
      )}

      {tab === 'peran' && (
        <div className="grid cols-2">
          {b.roles.length === 0 && <div className="card"><Empty title="Belum ada peran" body="Tambahkan peran seperti Product Owner, Scrum Master, atau Engineer lengkap dengan job desk-nya." /></div>}
          {b.roles.map((r) => {
            const mem = b.members.filter((m) => m.role_id === r.id);
            return (
              <article className="card stack" key={r.id} style={{ borderLeft: `5px solid ${r.color}` }}>
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div>
                    <h3 style={{ fontWeight: 800, fontSize: 17 }}>{r.name}</h3>
                    <span className="badge" style={{ background: `${r.color}22`, color: r.color }}>
                      {ROLE_KIND_LABEL[r.kind]}
                    </span>
                  </div>
                  <div className="row">
                    <button className="icon-btn sm" aria-label="Ubah peran" onClick={() => setRoleEdit(r)}>
                      <Icon name="edit" size={15} />
                    </button>
                    <button
                      className="icon-btn sm"
                      aria-label="Hapus peran"
                      onClick={() => setDel({ title: 'Hapus peran?', body: `Peran ${r.name} dihapus; anggota yang memegangnya menjadi tanpa peran.`, path: `/roles/${r.id}` })}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--ink-2)' }}>
                  {r.responsibilities.map((x, i) => (
                    <li key={i} style={{ marginBottom: 3 }}>
                      {x}
                    </li>
                  ))}
                  {r.responsibilities.length === 0 && <li className="muted">Belum ada job desk.</li>}
                </ul>
                {mem.length > 0 && (
                  <div className="row wrap">
                    {mem.map((m) => (
                      <span className="row small" key={m.id} style={{ gap: 6 }}>
                        <Avatar name={m.name} color={m.color} size={22} /> {m.name}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {tab === 'anggota' && (
        <div className="card">
          {b.members.length === 0 ? (
            <Empty title="Belum ada anggota" body="Tambahkan anggota, tentukan tim dan perannya." />
          ) : (
            b.members.map((m) => (
              <div className="list-row" key={m.id}>
                <Avatar name={m.name} color={m.color} size={40} />
                <div className="grow">
                  <b>{m.name}</b>
                  <div className="muted small">
                    {m.role_id ? roles.get(m.role_id)?.name : 'Tanpa peran'} · {m.team_id ? teams.get(m.team_id)?.name : 'Tanpa tim'}
                  </div>
                </div>
                <span className="muted small hide-sm">{m.capacity_hours} j/minggu</span>
                {m.user_id ? (
                  <span className="badge green">Akun terhubung</span>
                ) : (
                  <>
                    {access?.invitations.some((i) => i.member_id === m.id || (!!m.email && i.email === m.email.trim().toLowerCase())) && <span className="badge orange">Diundang</span>}
                    {isOwner && (
                      <button className="btn soft sm" onClick={() => setInvite({ member: m })}>
                        Undang
                      </button>
                    )}
                  </>
                )}
                <button className="icon-btn sm" aria-label={`Ubah ${m.name}`} onClick={() => setMemEdit(m)}>
                  <Icon name="edit" size={15} />
                </button>
                <button
                  className="icon-btn sm"
                  aria-label={`Hapus ${m.name}`}
                  onClick={() => setDel({ title: 'Hapus anggota?', body: `${m.name} dikeluarkan dari proyek. Tugas yang ditugaskan padanya menjadi belum ditugaskan.`, path: `/members/${m.id}` })}
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'akses' && (
        <div className="stack">
          <div className="card">
            <div className="card-head">
              <h2 className="section">Orang dengan akses</h2>
            </div>
            {!access ? (
              <p className="muted">Memuat…</p>
            ) : (
              access.people.map((p) => (
                <div className="list-row" key={p.user_id}>
                  <Avatar name={p.name} size={40} />
                  <div className="grow">
                    <b>{p.name}</b>
                    {p.user_id === user?.id && <span className="muted"> (Anda)</span>}
                    <div className="muted small">{p.email}</div>
                  </div>
                  <span className={`badge ${p.is_owner ? 'blue' : 'gray'}`}>{p.is_owner ? 'Pemilik' : 'Anggota'}</span>
                  {!p.is_owner && (access.is_owner || p.user_id === user?.id) && (
                    <button className="btn ghost sm" onClick={() => setRemoving(p)}>
                      {p.user_id === user?.id ? 'Keluar' : 'Keluarkan'}
                    </button>
                  )}
                </div>
              ))
            )}
            <p className="hint" style={{ marginTop: 12 }}>
              Anggota yang diundang bisa membuka dan mengubah tugas, fitur, sprint, dan catatan waktu. Pengaturan proyek, penghapusan proyek, dan undangan hanya untuk pemilik.
            </p>
          </div>

          {isOwner && (
            <div className="card">
              <div className="card-head">
                <h2 className="section">Undangan tertunda</h2>
              </div>
              {!access || access.invitations.length === 0 ? (
                <Empty title="Tidak ada undangan tertunda" body="Klik Undang untuk mengundang anggota tim lewat email." />
              ) : (
                access.invitations.map((i) => (
                  <div className="list-row" key={i.id}>
                    <div className="grow">
                      <b>{i.email}</b>
                      <div className="muted small">
                        {i.invited_by_name ? `Diundang ${i.invited_by_name} · ` : ''}berlaku sampai {fmtDate(i.expires_at, true)}
                      </div>
                    </div>
                    <button
                      className="btn soft sm"
                      onClick={async () => {
                        const r = await run(() => api.post<InviteResult>(`/invitations/${i.id}/resend`));
                        if (r) {
                          setSent(r);
                          await loadAccess();
                        }
                      }}
                    >
                      Kirim ulang
                    </button>
                    <button className="icon-btn sm" aria-label={`Batalkan undangan ${i.email}`} onClick={() => setRevoking(i.id)}>
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'beban' && (
        <div className="card">
          <div className="card-head">
            <h2 className="section">Beban kerja {active ? active.name : ''}</h2>
          </div>
          {!active ? (
            <Empty title="Belum ada sprint" body="Buat sprint untuk melihat perbandingan beban dan kapasitas per anggota." />
          ) : b.members.length === 0 ? (
            <Empty title="Belum ada anggota" body="Tambahkan anggota agar beban bisa dihitung." />
          ) : (
            b.members.map((m) => {
              const mine = b.tasks.filter((t) => t.sprint_id === active.id && t.assignee_id === m.id);
              const est = sum(mine.map((t) => t.estimate_minutes));
              const cap = sprintCapacityMinutes(active, [m], b.project.focus_factor);
              const over = cap > 0 && est > cap;
              return (
                <div className="list-row" key={m.id}>
                  <Avatar name={m.name} color={m.color} />
                  <div className="grow">
                    <div className="row between small" style={{ marginBottom: 4 }}>
                      <b>{m.name}</b>
                      <span className="muted tnum" style={{ color: over ? 'var(--red)' : undefined }}>
                        {fmtMinutes(est)} / {fmtMinutes(cap)} · {mine.length} tugas
                      </span>
                    </div>
                    <Progress pct={cap ? (est / cap) * 100 : 0} color={over ? 'var(--red)' : m.color} />
                  </div>
                </div>
              );
            })
          )}
          <p className="hint" style={{ marginTop: 12 }}>
            Kapasitas = jam per minggu × lama sprint × faktor fokus ({Math.round(b.project.focus_factor * 100)}%). Tugas tanpa estimasi tidak dihitung.
          </p>
        </div>
      )}

      {teamEdit && <TeamModal team={teamEdit === 'new' ? undefined : teamEdit} onClose={() => setTeamEdit(null)} />}
      {roleEdit && <RoleModal role={roleEdit === 'new' ? undefined : roleEdit} onClose={() => setRoleEdit(null)} />}
      {memEdit && <MemberModal member={memEdit === 'new' ? undefined : memEdit} onClose={() => setMemEdit(null)} />}
      {invite && (
        <InviteModal
          member={invite.member}
          onClose={() => setInvite(null)}
          onSent={async (r) => {
            setInvite(null);
            setSent(r);
            await loadAccess();
          }}
        />
      )}
      {sent && <SentModal result={sent} onClose={() => setSent(null)} />}
      {removing && (
        <Confirm
          title={removing.user_id === user?.id ? 'Keluar dari proyek?' : 'Keluarkan anggota?'}
          body={
            removing.user_id === user?.id
              ? `Anda tidak akan bisa membuka proyek ini lagi sampai diundang kembali.`
              : `${removing.name} tidak akan bisa membuka proyek ini lagi. Tugas dan catatan waktunya tetap ada.`
          }
          confirmLabel={removing.user_id === user?.id ? 'Keluar' : 'Keluarkan'}
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            const leaving = removing.user_id === user?.id;
            const r = await run(() => api.del(`/projects/${b.project.id}/collaborators/${removing.user_id}`));
            if (!r) return;
            if (leaving) {
              nav('/');
              return;
            }
            await loadAccess();
            await reload();
          }}
        />
      )}
      {revoking && (
        <Confirm
          title="Batalkan undangan?"
          body="Tautan undangan itu tidak akan bisa dipakai lagi. Anda bisa mengundang orang yang sama kapan saja."
          confirmLabel="Batalkan undangan"
          onClose={() => setRevoking(null)}
          onConfirm={async () => {
            await run(() => api.del(`/invitations/${revoking}`));
            await loadAccess();
          }}
        />
      )}
      {del && (
        <Confirm
          title={del.title}
          body={del.body}
          onClose={() => setDel(null)}
          onConfirm={async () => {
            await run(() => api.del(del.path));
            await reload();
          }}
        />
      )}
    </>
  );
}

function TeamModal({ team, onClose }: { team?: TeamT; onClose: () => void }) {
  const { b, reload } = useProject();
  const run = useAction();
  const [f, setF] = useState({ name: team?.name ?? '', focus: team?.focus ?? '', color: team?.color ?? TEAM_COLORS[b.teams.length % TEAM_COLORS.length] });
  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await run(() => (team ? api.put(`/teams/${team.id}`, f) : api.post(`/projects/${b.project.id}/teams`, f)));
    if (r) {
      await reload();
      onClose();
    }
  }
  return (
    <Modal title={team ? 'Ubah tim' : 'Tim baru'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Nama tim">
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus />
        </Field>
        <Field label="Fokus">
          <input className="input" value={f.focus} onChange={(e) => setF({ ...f, focus: e.target.value })} placeholder="mis. Backend, Mobile, QA" />
        </Field>
        <div className="row wrap" role="radiogroup" aria-label="Warna">
          {TEAM_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              role="radio"
              aria-checked={c === f.color}
              aria-label={`Warna ${c}`}
              onClick={() => setF({ ...f, color: c })}
              style={{ width: 30, height: 30, borderRadius: '50%', background: c, border: c === f.color ? '3px solid var(--ink)' : '3px solid transparent' }}
            />
          ))}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button className="btn">Simpan</button>
        </div>
      </form>
    </Modal>
  );
}

function RoleModal({ role, onClose }: { role?: Role; onClose: () => void }) {
  const { b, reload } = useProject();
  const run = useAction();
  const [f, setF] = useState({
    name: role?.name ?? '',
    kind: (role?.kind ?? 'developer') as RoleKind,
    color: role?.color ?? '#4A22D6',
    lines: role?.responsibilities.length ? role.responsibilities : [''],
  });
  const missing = ROLE_TEMPLATES.filter((t) => !b.roles.some((r) => r.name === t.name));
  async function save(e: FormEvent) {
    e.preventDefault();
    const body = { name: f.name, kind: f.kind, color: f.color, responsibilities: f.lines.map((l) => l.trim()).filter(Boolean) };
    const r = await run(() => (role ? api.put(`/roles/${role.id}`, body) : api.post(`/projects/${b.project.id}/roles`, body)));
    if (r) {
      await reload();
      onClose();
    }
  }
  return (
    <Modal title={role ? 'Ubah peran' : 'Peran baru'} onClose={onClose} wide>
      <form className="stack" onSubmit={save}>
        {!role && missing.length > 0 && (
          <Field label="Mulai dari templat">
            <select
              className="select"
              value=""
              onChange={(e) => {
                const t = ROLE_TEMPLATES.find((x) => x.name === e.target.value);
                if (t) setF({ name: t.name, kind: t.kind, color: t.color, lines: [...t.responsibilities] });
              }}
            >
              <option value="">Pilih templat (opsional)…</option>
              {missing.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="form-grid two">
          <Field label="Nama peran">
            <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
          <Field label="Jenis dalam Scrum">
            <select className="select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as RoleKind })}>
              {(Object.keys(ROLE_KIND_LABEL) as RoleKind[]).map((k) => (
                <option key={k} value={k}>
                  {ROLE_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <span className="label">Job desk</span>
        {f.lines.map((l, i) => (
          <div className="row" key={i}>
            <input className="input sm" value={l} onChange={(e) => setF({ ...f, lines: f.lines.map((x, j) => (j === i ? e.target.value : x)) })} aria-label={`Job desk ${i + 1}`} />
            <button type="button" className="icon-btn sm" aria-label="Hapus baris" onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })}>
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
        <div>
          <button type="button" className="btn soft sm" onClick={() => setF({ ...f, lines: [...f.lines, ''] })}>
            <Icon name="plus" size={14} /> Tambah baris
          </button>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button className="btn">Simpan</button>
        </div>
      </form>
    </Modal>
  );
}

function MemberModal({ member, onClose }: { member?: Member; onClose: () => void }) {
  const { b, reload } = useProject();
  const run = useAction();
  const [f, setF] = useState({
    name: member?.name ?? '',
    email: member?.email ?? '',
    team_id: member?.team_id ?? '',
    role_id: member?.role_id ?? '',
    capacity_hours: member?.capacity_hours ?? 30,
  });
  async function save(e: FormEvent) {
    e.preventDefault();
    const body = { ...f, team_id: f.team_id || null, role_id: f.role_id || null };
    const r = await run(() => (member ? api.put(`/members/${member.id}`, body) : api.post(`/projects/${b.project.id}/members`, body)));
    if (r) {
      await reload();
      onClose();
    }
  }
  return (
    <Modal title={member ? 'Ubah anggota' : 'Anggota baru'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Nama">
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus />
        </Field>
        <Field label="Email">
          <input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <div className="form-grid two">
          <Field label="Tim">
            <select className="select" value={f.team_id} onChange={(e) => setF({ ...f, team_id: e.target.value })}>
              <option value="">Tanpa tim</option>
              {b.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Peran">
            <select className="select" value={f.role_id} onChange={(e) => setF({ ...f, role_id: e.target.value })}>
              <option value="">Tanpa peran</option>
              {b.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label={`Kapasitas: ${f.capacity_hours} jam/minggu`} hint="Jam yang bisa dialokasikan untuk proyek ini, di luar cuti dan pekerjaan lain.">
          <input type="range" min={4} max={60} step={2} value={f.capacity_hours} onChange={(e) => setF({ ...f, capacity_hours: Number(e.target.value) })} />
        </Field>
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button className="btn">Simpan</button>
        </div>
      </form>
    </Modal>
  );
}

function InviteModal({ member, onClose, onSent }: { member?: Member; onClose: () => void; onSent: (r: InviteResult) => void | Promise<void> }) {
  const { b } = useProject();
  const run = useAction();
  const [email, setEmail] = useState(member?.email ?? '');
  const [memberId, setMemberId] = useState(member?.id ?? '');
  const [busy, setBusy] = useState(false);
  // Hanya anggota yang belum punya akun terhubung yang bisa dihubungkan.
  const free = b.members.filter((m) => !m.user_id);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() => api.post<InviteResult>(`/projects/${b.project.id}/invitations`, { email: email.trim(), member_id: memberId || null }));
    setBusy(false);
    if (r) await onSent(r);
  }

  return (
    <Modal title="Undang anggota" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Email" hint="Penerima harus masuk atau mendaftar dengan email yang sama untuk menerima undangan.">
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nama@email.com" required autoFocus />
        </Field>
        <Field label="Hubungkan ke anggota (opsional)" hint="Menandai anggota di daftar ini sebagai pemilik akun yang diundang.">
          <select
            className="select"
            value={memberId}
            onChange={(e) => {
              const id = e.target.value;
              setMemberId(id);
              const m = b.members.find((x) => x.id === id);
              if (m?.email && !email.trim()) setEmail(m.email);
            }}
          >
            <option value="">Tidak dihubungkan</option>
            {free.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </Field>
        <p className="hint">Orang yang diundang bisa membuka dan mengubah tugas, fitur, sprint, dan catatan waktu proyek ini. Pengaturan dan penghapusan proyek tetap hanya untuk Anda.</p>
        <div className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button className="btn" disabled={busy || !email.trim()}>
            {busy ? 'Mengirim…' : 'Kirim undangan'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SentModal({ result, onClose }: { result: InviteResult; onClose: () => void }) {
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(result.link);
      toast('Tautan disalin');
    } catch {
      toast('Tidak bisa menyalin otomatis. Pilih tautannya lalu salin manual.', true);
    }
  }
  return (
    <Modal title={result.email_sent ? 'Undangan terkirim' : 'Undangan dibuat'} onClose={onClose}>
      <div className="stack">
        {result.email_sent ? (
          <p className="muted">
            Email undangan dikirim ke <b>{result.email}</b>. Penerima perlu masuk atau mendaftar dengan email itu, lalu menerima undangan. Tautan berlaku 7 hari.
          </p>
        ) : (
          <p className="muted">
            Email belum bisa dikirim (pengaturan SMTP belum diisi atau pengiriman gagal). Bagikan tautan di bawah ini langsung ke <b>{result.email}</b>. Tautan berlaku 7 hari.
          </p>
        )}
        <Field label="Tautan undangan" hint="Hanya berfungsi untuk akun dengan email yang diundang.">
          <div className="row">
            <input className="input" readOnly value={result.link} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn soft" onClick={copy}>
              <Icon name="link" size={16} /> Salin
            </button>
          </div>
        </Field>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            Selesai
          </button>
        </div>
      </div>
    </Modal>
  );
}
