import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import * as api from '../lib/api';
import type { InvitePreview } from '../lib/types';
import { useAuth } from '../context';
import { Logo } from '../lib/icons';

/** Menyimpan token undangan selama pengguna masuk/mendaftar/verifikasi email, lalu dilanjutkan otomatis. */
export const INVITE_KEY = 'rakit_invite';

/** Halaman tujuan tautan di email undangan: /undangan?token=... */
export default function AcceptInvite() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const [info, setInfo] = useState<InvitePreview | null>(null);
  const [error, setError] = useState(token ? '' : 'Tautan undangan tidak lengkap.');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    api
      .post<InvitePreview>('/invites/preview', { token })
      .then(setInfo)
      .catch((e) => {
        localStorage.removeItem(INVITE_KEY);
        setError(e instanceof Error ? e.message : 'Undangan tidak valid');
      });
  }, [token]);

  // Belum masuk: ingat undangannya supaya setelah masuk/daftar pengguna dibawa kembali ke sini.
  useEffect(() => {
    if (token && info && !user) localStorage.setItem(INVITE_KEY, token);
  }, [token, info, user]);

  async function accept() {
    setBusy(true);
    setError('');
    try {
      const r = await api.post<{ project_id: string; project_name: string }>('/invites/accept', { token });
      localStorage.removeItem(INVITE_KEY);
      nav(`/p/${r.project_id}`, { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menerima undangan');
    } finally {
      setBusy(false);
    }
  }

  function later() {
    localStorage.removeItem(INVITE_KEY);
    nav('/', { replace: true });
  }

  function switchAccount() {
    localStorage.setItem(INVITE_KEY, token);
    signOut();
  }

  const wrongAccount = !!(user && info && user.email.trim().toLowerCase() !== info.email);

  return (
    <div className="auth-form" style={{ minHeight: '100dvh' }}>
      <div className="auth-box stack">
        <div className="brand">
          <Logo /> Rakit
        </div>

        {!info && !error && (
          <>
            <h1>Memeriksa undangan…</h1>
            <p className="muted">Sebentar, kami sedang memeriksa tautan Anda.</p>
          </>
        )}

        {!info && error && (
          <>
            <h1>Undangan tidak bisa dipakai</h1>
            <p className="error-text" role="alert">
              {error}
            </p>
            <Link to="/" className="btn block">
              Ke beranda
            </Link>
          </>
        )}

        {info && (
          <>
            <h1>Gabung ke “{info.project_name}”</h1>
            <p className="muted">
              {info.inviter_name ? <b>{info.inviter_name}</b> : 'Pemilik proyek'} mengundang <b>{info.email}</b> untuk bergabung ke proyek ini di Rakit.
            </p>

            {!user && (
              <>
                <p className="muted">
                  Masuk atau daftar dengan email <b>{info.email}</b> untuk menerima undangan. Setelah itu Anda dibawa kembali ke sini.
                </p>
                <Link to="/" className="btn block">
                  Masuk atau daftar
                </Link>
              </>
            )}

            {user && wrongAccount && (
              <>
                <p className="error-text" role="alert">
                  Anda masuk sebagai {user.email}, sedangkan undangan ini untuk {info.email}. Masuk dengan email yang diundang untuk menerimanya.
                </p>
                <button className="btn block" onClick={switchAccount}>
                  Keluar dan ganti akun
                </button>
                <button className="btn ghost block" onClick={later}>
                  Nanti saja
                </button>
              </>
            )}

            {user && !wrongAccount && (
              <>
                {error && (
                  <p className="error-text" role="alert">
                    {error}
                  </p>
                )}
                <button className="btn block" onClick={accept} disabled={busy}>
                  {busy ? 'Memproses…' : 'Terima undangan'}
                </button>
                <button className="btn ghost block" onClick={later} disabled={busy}>
                  Nanti saja
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
