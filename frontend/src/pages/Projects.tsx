import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../lib/api';
import type { ProjectSummary } from '../lib/types';
import { Icon } from '../lib/icons';
import { Empty, Progress, Spinner } from '../components/ui';
import { fmtDate, relativeDays } from '../lib/util';
import { useAuth } from '../context';

const METHOD_LABEL = { hybrid: 'Scrum-ban', scrum: 'Scrum', kanban: 'Kanban' } as const;
const STATUS_BADGE = { active: ['Aktif', 'green'], paused: ['Dijeda', 'orange'], archived: ['Arsip', 'gray'] } as const;

export default function Projects() {
  const { user } = useAuth();
  const [rows, setRows] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get<ProjectSummary[]>('/projects')
      .then(setRows)
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Empty title="Gagal memuat" body={error} />;
  if (!rows) return <Spinner />;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            Halo, <em>{user?.name.split(' ')[0]}</em>
          </h1>
          <p>{rows.length ? 'Pilih proyek untuk dilanjutkan.' : 'Mulai dari satu proyek, sisanya menyusul.'}</p>
        </div>
        <Link to="/baru" className="btn">
          <Icon name="plus" size={18} /> Proyek baru
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="card">
          <Empty
            title="Belum ada proyek"
            body="Buat proyek pertama: tentukan jumlah tim, peran dan tugas masing-masing, lalu pilih cara kerja Scrum, Kanban, atau campuran."
            action={
              <Link to="/baru" className="btn">
                Buat proyek
              </Link>
            }
          />
        </div>
      ) : (
        <div className="grid cols-3">
          {rows.map((p) => {
            const pct = p.feature_total ? Math.round((p.feature_done / p.feature_total) * 100) : 0;
            const [sLabel, sTone] = STATUS_BADGE[p.status];
            return (
              <Link key={p.id} to={`/p/${p.id}`} className="card project-card">
                <div className="row">
                  <span className="key-chip">{(p.key || p.name.slice(0, 3)).toUpperCase().slice(0, 3)}</span>
                  <div className="grow">
                    <h3 style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-0.02em' }}>{p.name}</h3>
                    <span className="muted small">{METHOD_LABEL[p.methodology]}</span>
                  </div>
                  {!p.is_owner && <span className="badge blue">Dibagikan</span>}
                  <span className={`badge ${sTone}`}>{sLabel}</span>
                </div>
                {p.description && (
                  <p className="muted small" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {p.description}
                  </p>
                )}
                <div>
                  <div className="row between small" style={{ marginBottom: 6 }}>
                    <b>{pct}% fitur selesai</b>
                    <span className="muted tnum">
                      {p.feature_done}/{p.feature_total}
                    </span>
                  </div>
                  <Progress pct={pct} />
                </div>
                <div className="stat-row">
                  <div>
                    <b>{p.member_count}</b>
                    <span>anggota</span>
                  </div>
                  <div>
                    <b>
                      {p.task_done}/{p.task_total}
                    </b>
                    <span>tugas</span>
                  </div>
                  <div>
                    <b>{p.target_date ? fmtDate(p.target_date) : '—'}</b>
                    <span>{p.target_date ? relativeDays(p.target_date) : 'target rilis'}</span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
