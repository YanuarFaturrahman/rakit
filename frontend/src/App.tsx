import { useState } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useAuth, useProject, ProjectProvider } from './context';
import { Icon, Logo, type IconName } from './lib/icons';
import { Modal, Spinner, Empty } from './components/ui';
import AuthPage from './pages/Auth';
import VerifyEmail from './pages/VerifyEmail';
import AcceptInvite, { INVITE_KEY } from './pages/AcceptInvite';
import Projects from './pages/Projects';
import Wizard from './pages/Wizard';
import Overview from './pages/Overview';
import Board from './pages/Board';
import Features from './pages/Features';
import Sprints from './pages/Sprints';
import Timeline from './pages/Timeline';
import TimePage from './pages/TimePage';
import Team from './pages/Team';
import Retro from './pages/Retro';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Spinner />;
  if (!user)
    return (
      <Routes>
        <Route path="verifikasi" element={<VerifyEmail />} />
        <Route path="undangan" element={<AcceptInvite />} />
        <Route path="*" element={<AuthPage />} />
      </Routes>
    );
  // Undangan yang tertunda (pengguna harus masuk/mendaftar dulu): lanjutkan setelah masuk.
  const pendingInvite = localStorage.getItem(INVITE_KEY);
  if (pendingInvite && loc.pathname !== '/undangan' && loc.pathname !== '/verifikasi')
    return <Navigate to={`/undangan?token=${encodeURIComponent(pendingInvite)}`} replace />;
  return (
    <Routes>
      <Route path="verifikasi" element={<VerifyEmail />} />
      <Route path="undangan" element={<AcceptInvite />} />
      <Route element={<Shell />}>
        <Route index element={<Projects />} />
        <Route path="baru" element={<Wizard />} />
      </Route>
      <Route path="p/:id" element={<ProjectShell />}>
        <Route index element={<Overview />} />
        <Route path="board" element={<Board />} />
        <Route path="fitur" element={<Features />} />
        <Route path="sprint" element={<Sprints />} />
        <Route path="linimasa" element={<Timeline />} />
        <Route path="waktu" element={<TimePage />} />
        <Route path="tim" element={<Team />} />
        <Route path="retro" element={<Retro />} />
        <Route path="pengaturan" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function UserMenu() {
  const { user, signOut } = useAuth();
  return (
    <div className="row">
      <span className="small muted hide-sm">{user?.name}</span>
      <button className="icon-btn" onClick={signOut} aria-label="Keluar" title="Keluar">
        <Icon name="logout" />
      </button>
    </div>
  );
}

/** Kerangka halaman di luar proyek (daftar proyek, wizard). */
function Shell() {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-in">
          <Link to="/" className="brand">
            <Logo /> Rakit
          </Link>
          <div className="top-actions">
            <UserMenu />
          </div>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
}

const NAV: NavItem[] = [
  { to: '', label: 'Ringkasan', icon: 'home', end: true },
  { to: 'board', label: 'Board', icon: 'board' },
  { to: 'fitur', label: 'Fitur', icon: 'checkCircle' },
  { to: 'sprint', label: 'Sprint', icon: 'zap' },
  { to: 'linimasa', label: 'Linimasa', icon: 'gantt' },
  { to: 'waktu', label: 'Waktu', icon: 'clock' },
  { to: 'tim', label: 'Tim', icon: 'users' },
  { to: 'retro', label: 'Retro', icon: 'message' },
  { to: 'pengaturan', label: 'Pengaturan', icon: 'sliders' },
];
const TABS = ['', 'board', 'fitur', 'waktu'];

function ProjectShell() {
  const { id = '' } = useParams();
  return (
    <ProjectProvider id={id}>
      {(ready, error) =>
        ready ? (
          <ProjectFrame id={id} />
        ) : error ? (
          <div className="page">
            <Empty
              title="Proyek tidak bisa dibuka"
              body={error}
              action={
                <Link to="/" className="btn">
                  Kembali ke daftar proyek
                </Link>
              }
            />
          </div>
        ) : (
          <Spinner />
        )
      }
    </ProjectProvider>
  );
}

function ProjectFrame({ id }: { id: string }) {
  const { b } = useProject();
  const [more, setMore] = useState(false);
  const loc = useLocation();
  const base = `/p/${id}`;
  const rest = NAV.filter((n) => !TABS.includes(n.to));
  const restActive = rest.some((n) => loc.pathname.startsWith(`${base}/${n.to}`));
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-in">
          <Link to="/" className="brand" aria-label="Semua proyek">
            <Logo />
            <span className="hide-sm">Rakit</span>
          </Link>
          <span className="brand-sub" title={b.project.name}>
            {b.project.name}
          </span>
          <nav className="topnav" aria-label="Navigasi proyek">
            {NAV.map((n) => (
              <NavLink key={n.to} to={`${base}/${n.to}`.replace(/\/$/, '')} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
                <Icon name={n.icon} size={17} /> {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="top-actions">
            <UserMenu />
          </div>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
      <nav className="tabbar" aria-label="Navigasi utama">
        {NAV.filter((n) => TABS.includes(n.to)).map((n) => (
          <NavLink key={n.to} to={`${base}/${n.to}`.replace(/\/$/, '')} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <Icon name={n.icon} />
            {n.label}
          </NavLink>
        ))}
        <button className={restActive ? 'active' : ''} onClick={() => setMore(true)}>
          <Icon name="menu" />
          Lainnya
        </button>
      </nav>
      {more && (
        <Modal title="Menu proyek" onClose={() => setMore(false)}>
          <div className="stack" style={{ gap: 4 }}>
            {rest.map((n) => (
              <NavLink
                key={n.to}
                to={`${base}/${n.to}`}
                onClick={() => setMore(false)}
                className="list-row"
                style={{ fontWeight: 700 }}
              >
                <Icon name={n.icon} /> <span className="grow">{n.label}</span>
                <Icon name="chevronRight" size={16} />
              </NavLink>
            ))}
            <Link to="/" className="list-row" style={{ fontWeight: 700 }} onClick={() => setMore(false)}>
              <Icon name="folder" /> <span className="grow">Semua proyek</span>
              <Icon name="chevronRight" size={16} />
            </Link>
          </div>
        </Modal>
      )}
    </div>
  );
}
