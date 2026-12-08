import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useProject } from '../context';
import { Empty } from '../components/ui';
import {
  RISK_LABEL,
  addDays,
  byId,
  diffDays,
  featureProgress,
  featureRisk,
  fmtDate,
  isWeekend,
  monthName,
  parseDate,
  startOfWeek,
  today,
} from '../lib/util';

export default function Timeline() {
  const { b } = useProject();
  const [zoom, setZoom] = useState<'hari' | 'minggu'>('hari');
  const dw = zoom === 'hari' ? 30 : 12;
  const teams = useMemo(() => byId(b.teams), [b.teams]);

  const dated = b.features.filter((f) => f.due_date);
  const undated = b.features.filter((f) => !f.due_date);

  const range = useMemo(() => {
    const points: string[] = [today()];
    b.sprints.forEach((s) => points.push(s.start_date.slice(0, 10), s.end_date.slice(0, 10)));
    dated.forEach((f) => points.push((f.start_date ?? f.due_date!).slice(0, 10), f.due_date!.slice(0, 10)));
    if (b.project.target_date) points.push(b.project.target_date.slice(0, 10));
    b.events.filter((e) => e.kind === 'milestone' || e.kind === 'release').forEach((e) => points.push(e.starts_on.slice(0, 10)));
    points.sort();
    const from = startOfWeek(addDays(points[0], -2));
    const to = addDays(points[points.length - 1], 9);
    return { from, days: Math.max(14, diffDays(from, to) + 1) };
  }, [b, dated]);

  if (b.features.length === 0 && b.sprints.length === 0) {
    return (
      <div className="card">
        <Empty title="Linimasa masih kosong" body="Tambahkan fitur dengan tanggal mulai dan tenggat, atau buat sprint, lalu jadwalnya tampil di sini." action={<Link className="btn" to={`/p/${b.project.id}/fitur`}>Ke daftar fitur</Link>} />
      </div>
    );
  }

  const width = range.days * dw;
  const left = (d: string) => diffDays(range.from, d.slice(0, 10)) * dw;
  const todayX = left(today()) + dw / 2;
  const target = b.project.target_date?.slice(0, 10);
  const days = Array.from({ length: range.days }, (_, i) => addDays(range.from, i));

  const milestones = b.events.filter((e) => e.kind === 'milestone' || e.kind === 'release');

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            <em>Linimasa</em> proyek
          </h1>
          <p>Sprint, fitur, dan tonggak dalam satu pandangan. Garis merah muda menandai hari ini.</p>
        </div>
        <div className="pill-tabs" role="tablist" aria-label="Skala">
          {(['hari', 'minggu'] as const).map((z) => (
            <button key={z} role="tab" aria-selected={zoom === z} className={zoom === z ? 'on' : ''} onClick={() => setZoom(z)}>
              Per {z}
            </button>
          ))}
        </div>
      </div>

      <div className="gantt">
        <div className="gantt-grid" style={{ width: width + 168 }}>
          <div className="g-head">
            <div className="g-label">Item</div>
            <div className="g-days" style={{ width }}>
              {days.map((d, i) => {
                const monday = parseDate(d).getDay() === 1;
                const show = zoom === 'hari' ? true : monday;
                return (
                  <div key={d} className={`g-day ${isWeekend(d) ? 'we' : ''}`} style={{ left: i * dw, width: dw }}>
                    {show && (zoom === 'hari' ? d.slice(8) : `${d.slice(8)} ${monthName(d)}`)}
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ position: 'relative' }}>
            <div className="g-today" style={{ left: 168 + todayX }} aria-hidden="true" />

            {b.sprints.map((s) => (
              <Row key={s.id} label={s.name} width={width}>
                <Bar
                  x={left(s.start_date)}
                  w={(diffDays(s.start_date.slice(0, 10), s.end_date.slice(0, 10)) + 1) * dw}
                  color={s.status === 'active' ? 'var(--green)' : s.status === 'completed' ? 'var(--ink-3)' : 'var(--blue)'}
                  title={`${s.name} · ${fmtDate(s.start_date.slice(0, 10))} – ${fmtDate(s.end_date.slice(0, 10))}`}
                  text={s.goal || s.name}
                />
              </Row>
            ))}

            {milestones.length > 0 && (
              <Row label="Tonggak" width={width}>
                {milestones.map((m) => (
                  <span
                    key={m.id}
                    title={`${m.title} · ${fmtDate(m.starts_on.slice(0, 10))}`}
                    style={{ position: 'absolute', top: 11, left: left(m.starts_on) + dw / 2 - 12, display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', color: 'var(--pink)' }}
                  >
                    ◆ {m.title}
                  </span>
                ))}
              </Row>
            )}

            {target && (
              <Row label="Target rilis" width={width}>
                <span style={{ position: 'absolute', top: 11, left: left(target) + dw / 2 - 8, fontWeight: 800, color: 'var(--primary)', whiteSpace: 'nowrap' }}>
                  ▲ {fmtDate(target, true)}
                </span>
              </Row>
            )}

            {dated.map((f) => {
              const p = featureProgress(f, b.items);
              const risk = featureRisk(f, p.pct);
              const start = (f.start_date ?? f.due_date!).slice(0, 10);
              const end = f.due_date!.slice(0, 10);
              const color = risk === 'overdue' ? 'var(--red)' : risk === 'at_risk' ? 'var(--orange)' : risk === 'done' ? 'var(--green)' : teams.get(f.team_id ?? '')?.color ?? 'var(--primary)';
              return (
                <Row key={f.id} label={f.title} width={width}>
                  <Bar
                    x={left(start)}
                    w={(diffDays(start, end) + 1) * dw}
                    color={color}
                    progress={p.pct}
                    title={`${f.title} · ${fmtDate(start)} – ${fmtDate(end)} · ${p.pct}% · ${RISK_LABEL[risk]}`}
                    text={`${f.title} · ${p.pct}%`}
                  />
                </Row>
              );
            })}
          </div>
        </div>
      </div>

      <div className="row wrap legend" style={{ marginTop: 14 }}>
        <span><i className="dot" style={{ ['--c' as string]: 'var(--blue)' }} /> Sprint direncanakan</span>
        <span><i className="dot" style={{ ['--c' as string]: 'var(--green)' }} /> Aktif / selesai</span>
        <span><i className="dot" style={{ ['--c' as string]: 'var(--orange)' }} /> Fitur berisiko</span>
        <span><i className="dot" style={{ ['--c' as string]: 'var(--red)' }} /> Terlambat</span>
      </div>

      {undated.length > 0 && (
        <section className="card" style={{ marginTop: 20 }}>
          <div className="card-head">
            <h2 className="section">Belum dijadwalkan · {undated.length}</h2>
            <Link className="btn soft sm" to={`/p/${b.project.id}/fitur`}>
              Atur tenggat
            </Link>
          </div>
          {undated.map((f) => (
            <div className="list-row" key={f.id}>
              <i className="dot" style={{ ['--c' as string]: teams.get(f.team_id ?? '')?.color ?? 'var(--ink-3)' }} />
              <span className="grow">{f.title}</span>
              <span className="muted small">{teams.get(f.team_id ?? '')?.name ?? 'Tanpa tim'}</span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function Row({ label, width, children }: { label: string; width: number; children: ReactNode }) {
  return (
    <div className="g-row">
      <div className="g-label" title={label}>
        {label}
      </div>
      <div className="g-track" style={{ width }}>
        {children}
      </div>
    </div>
  );
}

function Bar({ x, w, color, progress, title, text }: { x: number; w: number; color: string; progress?: number; title: string; text: string }) {
  return (
    <div className="g-bar" style={{ left: x, width: w, ['--c' as string]: color }} title={title}>
      {progress !== undefined && <i style={{ width: `${progress}%` }} />}
      <span>{text}</span>
    </div>
  );
}
