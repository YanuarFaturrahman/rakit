import type { Sprint } from '../lib/types';
import { dayName, fmtDate, velocity } from '../lib/util';

/** Burndown: garis ideal (putus-putus) vs. sisa pekerjaan nyata. */
export function BurndownChart({
  data,
  unit,
}: {
  data: { day: string; ideal: number; remaining: number | null }[];
  unit: string;
}) {
  const W = 560;
  const H = 220;
  const pad = { l: 34, r: 12, t: 12, b: 28 };
  const max = Math.max(1, ...data.map((d) => Math.max(d.ideal, d.remaining ?? 0)));
  const x = (i: number) => pad.l + (i / Math.max(1, data.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const ideal = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.ideal)}`).join(' ');
  const real = data
    .map((d, i) => (d.remaining === null ? null : `${i && data[i - 1].remaining !== null ? 'L' : 'M'}${x(i)},${y(d.remaining)}`))
    .filter(Boolean)
    .join(' ');
  const ticks = [0, 0.5, 1].map((t) => Math.round(max * t));
  const every = Math.max(1, Math.ceil(data.length / 7));
  return (
    <div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Burndown dalam ${unit}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {data.map(
          (d, i) =>
            i % every === 0 && (
              <text key={d.day} x={x(i)} y={H - 8} textAnchor="middle">
                {dayName(d.day)} {d.day.slice(8)}
              </text>
            ),
        )}
        <path d={ideal} fill="none" stroke="var(--ink-3)" strokeWidth={2} strokeDasharray="5 5" />
        {real && <path d={real} fill="none" stroke="var(--primary)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
        {data.map(
          (d, i) =>
            d.remaining !== null && <circle key={d.day} cx={x(i)} cy={y(d.remaining)} r={3.5} fill="var(--primary)" />,
        )}
      </svg>
      <div className="legend">
        <span>
          <i className="dot" style={{ ['--c' as string]: 'var(--ink-3)' }} /> Ideal
        </span>
        <span>
          <i className="dot" /> Sisa ({unit})
        </span>
      </div>
    </div>
  );
}

/** Velocity: komitmen vs. yang selesai pada sprint-sprint terakhir. */
export function VelocityChart({ sprints }: { sprints: Sprint[] }) {
  const v = velocity(sprints);
  if (!v.length) return null;
  const W = 560;
  const H = 200;
  const pad = { l: 30, r: 8, t: 10, b: 26 };
  const max = Math.max(1, ...v.map((s) => Math.max(s.committed, s.completed)));
  const bw = (W - pad.l - pad.r) / v.length;
  const y = (n: number) => pad.t + (1 - n / max) * (H - pad.t - pad.b);
  return (
    <div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Velocity per sprint">
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--line)" />
        {v.map((s, i) => {
          const cx = pad.l + i * bw + bw / 2;
          const w = Math.min(26, bw / 3);
          return (
            <g key={s.name}>
              <rect x={cx - w - 2} y={y(s.committed)} width={w} height={y(0) - y(s.committed)} rx={5} fill="var(--line-strong)" />
              <rect x={cx + 2} y={y(s.completed)} width={w} height={y(0) - y(s.completed)} rx={5} fill="var(--primary)" />
              <text x={cx} y={H - 8} textAnchor="middle">
                {s.name}
              </text>
              <text x={cx + 2 + w / 2} y={y(s.completed) - 4} textAnchor="middle">
                {s.completed}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="legend">
        <span>
          <i className="dot" style={{ ['--c' as string]: 'var(--line-strong)' }} /> Komitmen
        </span>
        <span>
          <i className="dot" /> Selesai
        </span>
      </div>
    </div>
  );
}

/** Batang mendatar sederhana: nilai per kategori. */
export function HBars({ rows, fmt }: { rows: { label: string; value: number; color?: string; sub?: string }[]; fmt?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="stack" style={{ gap: 12 }}>
      {rows.map((r) => (
        <div key={r.label}>
          <div className="row between small" style={{ marginBottom: 4 }}>
            <b>{r.label}</b>
            <span className="muted tnum">{r.sub ?? (fmt ? fmt(r.value) : r.value)}</span>
          </div>
          <div className="progress">
            <i style={{ width: `${(r.value / max) * 100}%`, ['--c' as string]: r.color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function RangeLabel({ a, b }: { a: string; b: string }) {
  return (
    <span className="muted small">
      {fmtDate(a)} – {fmtDate(b)}
    </span>
  );
}
