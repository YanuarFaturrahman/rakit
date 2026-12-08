import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context';
import * as api from '../lib/api';
import { Logo } from '../lib/icons';
import { Field } from '../components/ui';

export default function AuthPage() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Email yang menunggu verifikasi (setelah daftar, atau saat masuk dengan akun belum terverifikasi).
  const [pending, setPending] = useState<{ email: string; wait: number } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'in') await signIn(email, password);
      else {
        await signUp(name, email, password);
        // Email baru saja dikirim; tahan tombol kirim ulang selama 60 detik.
        setPending({ email: email.trim().toLowerCase(), wait: 60 });
        setPassword('');
      }
    } catch (err) {
      if (err instanceof api.ApiError && err.code === 'email_not_verified') {
        setPending({ email: email.trim().toLowerCase(), wait: 0 });
        return;
      }
      setError(err instanceof Error ? err.message : 'Gagal masuk');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <aside className="auth-art">
        <div className="brand" style={{ color: '#fff' }}>
          <Logo /> Rakit
        </div>
        <h2>Rakit produk, bukan rapat.</h2>
        <p>
          Atur tim, peran, sprint, dan tenggat fitur di satu tempat. Centang yang sudah jadi, lihat yang berisiko
          telat, dan catat ke mana waktu tim pergi.
        </p>
        <div className="chips">
          <span>Scrum</span>
          <span>Kanban</span>
          <span>Agile</span>
          <span>Burndown</span>
          <span>Time tracking</span>
        </div>
        <div className="ring" />
      </aside>
      <div className="auth-form">
        {pending ? (
          <PendingVerification
            email={pending.email}
            initialWait={pending.wait}
            onBack={() => {
              setPending(null);
              setMode('in');
              setError('');
            }}
          />
        ) : (
        <form className="auth-box stack" onSubmit={submit}>
          <div className="brand only-sm">
            <Logo /> Rakit
          </div>
          <div>
            <h1>{mode === 'in' ? 'Masuk' : 'Buat akun'}</h1>
            <p className="muted">
              {mode === 'in' ? 'Lanjutkan ke proyek Anda.' : 'Gratis dan hanya butuh satu menit.'}
            </p>
          </div>
          {mode === 'up' && (
            <Field label="Nama lengkap">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </Field>
          )}
          <Field label="Email">
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </Field>
          <Field label="Kata sandi" hint={mode === 'up' ? 'Minimal 8 karakter.' : undefined}>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
              minLength={mode === 'up' ? 8 : undefined}
              required
            />
          </Field>
          {error && <p className="error-text" role="alert">{error}</p>}
          <button className="btn block" disabled={busy}>
            {busy ? 'Memproses…' : mode === 'in' ? 'Masuk' : 'Daftar'}
          </button>
          <p className="small muted" style={{ textAlign: 'center' }}>
            {mode === 'in' ? 'Belum punya akun?' : 'Sudah punya akun?'}{' '}
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'in' ? 'up' : 'in');
                setError('');
              }}
              style={{ background: 'none', border: 0, color: 'var(--primary)', fontWeight: 700, padding: 0 }}
            >
              {mode === 'in' ? 'Daftar' : 'Masuk'}
            </button>
          </p>
        </form>
        )}
      </div>
    </div>
  );
}

/** Layar "cek email Anda" dengan tombol kirim ulang (jeda 60 detik). */
function PendingVerification({
  email,
  initialWait,
  onBack,
}: {
  email: string;
  initialWait: number;
  onBack: () => void;
}) {
  const [wait, setWait] = useState(initialWait);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function resend() {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await api.post('/auth/resend-verification', { email });
      setInfo('Jika email itu terdaftar dan belum terverifikasi, tautan baru sudah dikirim.');
      setWait(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim ulang');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-box stack">
      <div className="brand only-sm">
        <Logo /> Rakit
      </div>
      <div>
        <h1>Cek email Anda</h1>
        <p className="muted">
          Kami mengirim tautan verifikasi ke <strong>{email}</strong>. Buka tautan itu untuk mengaktifkan akun.
          Tautan berlaku 24 jam.
        </p>
      </div>
      <p className="small muted">Tidak menemukannya? Periksa folder spam atau promosi.</p>
      {info && <p className="notice info" role="status">{info}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <button className="btn block" onClick={resend} disabled={busy || wait > 0}>
        {busy ? 'Mengirim…' : wait > 0 ? `Kirim ulang (${wait} dtk)` : 'Kirim ulang email'}
      </button>
      <p className="small muted" style={{ textAlign: 'center' }}>
        <button
          type="button"
          onClick={onBack}
          style={{ background: 'none', border: 0, color: 'var(--primary)', fontWeight: 700, padding: 0 }}
        >
          Kembali ke halaman masuk
        </button>
      </p>
    </div>
  );
}
