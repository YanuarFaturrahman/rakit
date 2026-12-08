import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../lib/api';
import { useProject } from '../context';
import type { Activity, TimeRow } from '../lib/types';
import { BurndownChart, VelocityChart } from '../components/charts';
import { Empty, Progress, Tile } from '../components/ui';
import {
  PRIORITY_LABEL,
  RISK_LABEL,
  addDays,
  avgCycleHours,
  avgVelocity,
  burndown,
  diffDays,
  featureProgress,
  featureRisk,
  fmtDate,
  fmtDay,
  fmtHours,
  relativeDays,
  startOfWeek,
  sum,
  timeAgo,
  today,
} from '../lib/util';

const RISK_TONE = { done: 'green', overdue: 'red', at_risk: 'orange', on_track: 'blue', unscheduled: 'gray' } as const;

export default function Overview() {
  const { b } = useProject();
  const base = `/p/${b.project.id}`;
  const [activity, setActivity] = useState<Activity[]>([]);
  const [week, setWeek] = useState<TimeRow[]>([]);

  useEffect(() => {
    const from = startOfWeek(today());
    api.get<Activity[]>(`${base.replace('/p/', '/projects/')}/activity`).then(setActivity).catch(() => undefined);
    api
      .get<TimeRow[]>(`${base.replace('/p/', '/projects/')}/time?from=${from}&to=${addDays(from, 6)}`)
      .then((r) => setWeek(r.filter((x) => !x.timer_started_at)))
      .catch(() => undefined);
  }, [base]);

  const active = b.sprints.find((s) => s.status === 'active');
  const features = useMemo(
    () =>
      b.features.map((f) => {
        const p = featureProgress(f, b.items);
        return { f, p, risk: featureRisk(f, p.pct) };
      }),
    [b.features, b.items],
  );
  const done = features.filter((x) => x.f.status === 'done').length;
  const flagged = features.filter((x) => x.risk === 'overdue' || x.risk === 'at_risk');
  const upcoming = features
    .filter((x) => x.f.status !== 'done' && x.f.due_date)
    .sort((a, c) => a.f.due_date!.localeCompare(c.f.due_date!))
    .slice(0, 5);
  const tasksDone = b.tasks.filter((t) => t.status === 'done').length;
  const blocked = b.tasks.filter((t) => t.blocked && t.status !== 'done');
  const bd = active ? burndown(active, b.tasks) : null;
  const cycle = avgCycleHours(b.tasks);
  const velocity = avgVelocity(b.sprints);
  const target = b.project.target_date?.slice(0, 10);
  const events = b.events.filter((e) => e.starts_on.slice(0, 10) >= today() && e.starts_on.slice(0, 10) <= addDays(today(), 10)).slice(0, 5);
  const pct = b.features.length ? Math.round((done / b.features.length) * 100) : 0;
  const sprintLeft = active ? diffDays(today(), active.end_date.slice(0, 10)) + 1 : 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            <em>{b.project.name}</em>
          </h1>
          <p>{b.project.description || 'Ringkasan kemajuan, risiko tenggat, dan agenda terdekat.'}</p>
        </div>
        {target && (
          <div className="card flat" style={{ padding: '10px 16px' }}>
            <span className="eyebrow">Target rilis</span>
            <div>
              <b>{fmtDate(target, true)}</b> <span className="muted small">· {relativeDays(target)}</span>
            </div>
          </div>
        )}
      </div>

      <div className="grid cols-4" style={{ marginBottom: 20 }}>
        <Tile tone="t-purple" icon="checkCircle" label="Fitur selesai" value={`${done}/${b.features.length}`} note={`${pct}% dari seluruh fitur`} to={`${base}/fitur`} />
        <Tile
          tone="t-green"
          icon="zap"
          label="Sprint aktif"
          value={active ? active.name : '—'}
          note={active ? (sprintLeft > 0 ? `${sprintLeft} hari tersisa` : 'Melewati tanggal akhir') : 'Belum ada sprint berjalan'}
          to={`${base}/sprint`}
        />
        <Tile tone="t-blue" icon="board" label="Tugas selesai" value={`${tasksDone}/${b.tasks.length}`} note={blocked.length ? `${blocked.length} terhambat` : 'Tidak ada yang terhambat'} to={`${base}/board`} />
        <Tile tone={flagged.length ? 't-orange' : 't-pink'} icon={flagged.length ? 'alert' : 'clock'} label={flagged.length ? 'Tenggat berisiko' : 'Waktu minggu ini'} value={flagged.length ? flagged.length : fmtHours(sum(week.map((w) => w.minutes)))} note={flagged.length ? 'fitur terlambat atau berisiko' : 'tercatat oleh tim'} to={flagged.length ? `${base}/fitur` : `${base}/waktu`} />
      </div>

      <div className="grid split" style={{ alignItems: 'start' }}>
        <div className="stack">
          <section className="card">
            <div className="card-head">
              <h2 className="section">{active ? `Burndown · ${active.name}` : 'Sprint'}</h2>
              {active && <span className="badge green">{bd?.total ?? 0} {bd?.unit}</span>}
            </div>
            {bd && bd.total > 0 ? (
              <BurndownChart data={bd.points} unit={bd.unit} />
            ) : (
              <Empty
                title={active ? 'Sprint belum berisi tugas' : 'Belum ada sprint aktif'}
                body={active ? 'Masukkan tugas dari backlog agar burndown bisa dihitung.' : 'Rencanakan sprint pertama dan masukkan tugas dari backlog.'}
                action={<Link className="btn" to={`${base}/sprint`}>Rencanakan sprint</Link>}
              />
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="section">Tenggat fitur terdekat</h2>
              <Link className="btn soft sm" to={`${base}/linimasa`}>
                Linimasa
              </Link>
            </div>
            {upcoming.length === 0 ? (
              <p className="muted">Belum ada fitur dengan tenggat. Atur tenggat di daftar fitur.</p>
            ) : (
              upcoming.map(({ f, p, risk }) => (
                <div className="list-row" key={f.id}>
                  <div className="grow">
                    <b>{f.title}</b>
                    <div className="row small" style={{ gap: 10, marginTop: 4 }}>
                      <div style={{ width: 120 }}>
                        <Progress pct={p.pct} />
                      </div>
                      <span className="muted tnum">{p.pct}%</span>
                      <span className="muted">{PRIORITY_LABEL[f.priority]}</span>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className={`badge ${RISK_TONE[risk]}`}>{RISK_LABEL[risk]}</span>
                    <div className="muted small" style={{ marginTop: 4 }}>
                      {fmtDate(f.due_date!.slice(0, 10))} · {relativeDays(f.due_date!.slice(0, 10))}
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>

          {b.sprints.some((s) => s.status === 'completed') && (
            <section className="card">
              <div className="card-head">
                <h2 className="section">Velocity</h2>
                <span className="muted small">rata-rata {velocity} poin</span>
              </div>
              <VelocityChart sprints={b.sprints} />
            </section>
          )}
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-head">
              <h2 className="section">Agenda 10 hari ke depan</h2>
            </div>
            {events.length === 0 ? (
              <p className="muted">Tidak ada agenda terjadwal.</p>
            ) : (
              events.map((e) => (
                <div className="list-row" key={e.id}>
                  <div className="grow">
                    <b>{e.title}</b>
                    <div className="muted small">
                      {fmtDay(e.starts_on.slice(0, 10))} · {e.start_time.slice(0, 5)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="section">Kesehatan alur</h2>
            </div>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px 12px' }}>
              <dt className="muted">Rata-rata cycle time</dt>
              <dd style={{ margin: 0, fontWeight: 800 }}>{cycle === null ? '—' : cycle < 48 ? `${cycle.toFixed(1)} jam` : `${(cycle / 24).toFixed(1)} hari`}</dd>
              <dt className="muted">Velocity (3 sprint)</dt>
              <dd style={{ margin: 0, fontWeight: 800 }}>{velocity ? `${velocity} poin` : '—'}</dd>
              <dt className="muted">Tugas terhambat</dt>
              <dd style={{ margin: 0, fontWeight: 800, color: blocked.length ? 'var(--red)' : undefined }}>{blocked.length}</dd>
              <dt className="muted">Tanpa penanggung jawab</dt>
              <dd style={{ margin: 0, fontWeight: 800 }}>{b.tasks.filter((t) => !t.assignee_id && t.status !== 'done' && t.status !== 'backlog').length}</dd>
            </dl>
            {blocked.length > 0 && (
              <>
                <div className="divider" />
                {blocked.slice(0, 3).map((t) => (
                  <p className="small" key={t.id} style={{ marginBottom: 6 }}>
                    <b>{t.title}</b>
                    <span className="muted"> — {t.blocked_reason || 'terhambat'}</span>
                  </p>
                ))}
              </>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="section">Aktivitas terbaru</h2>
            </div>
            {activity.length === 0 ? (
              <p className="muted">Belum ada aktivitas.</p>
            ) : (
              activity.slice(0, 8).map((a) => (
                <div className="list-row" key={a.id} style={{ padding: '9px 0' }}>
                  <div className="grow small">
                    <b>{a.actor ?? 'Seseorang'}</b> {a.text}
                  </div>
                  <span className="muted small" style={{ whiteSpace: 'nowrap' }}>
                    {timeAgo(a.created_at)}
                  </span>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </>
  );
}
