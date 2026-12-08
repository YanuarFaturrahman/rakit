import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import * as api from '../lib/api';
import { Logo } from '../lib/icons';

/** Halaman tujuan tautan di email: /verifikasi?token=... */
export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'loading' | 'ok' | 'error'>(token ? 'loading' : 'error');
  const [message, setMessage] = useState(token ? '' : 'Tautan verifikasi tidak lengkap.');
  // Token hanya berlaku sekali; cegah permintaan ganda (mis. React StrictMode di mode dev).
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api
      .post<{ message: string }>('/auth/verify-email', { token })
      .then((r) => {
        setMessage(r.message);
        setState('ok');
      })
      .catch((err) => {
        setMessage(err instanceof Error ? err.message : 'Verifikasi gagal');
        setState('error');
      });
  }, [token]);

  return (
    <div className="auth-form" style={{ minHeight: '100dvh' }}>
      <div className="auth-box stack">
        <div className="brand">
          <Logo /> Rakit
        </div>
        {state === 'loading' && (
          <>
            <h1>Memverifikasi…</h1>
            <p className="muted">Sebentar, kami sedang memeriksa tautan Anda.</p>
          </>
        )}
        {state === 'ok' && (
          <>
            <h1>Email terverifikasi</h1>
            <p className="muted">{message}</p>
            <Link to="/" className="btn block">
              Lanjut masuk
            </Link>
          </>
        )}
        {state === 'error' && (
          <>
            <h1>Verifikasi gagal</h1>
            <p className="error-text" role="alert">{message}</p>
            <Link to="/" className="btn block">
              Ke halaman masuk
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
