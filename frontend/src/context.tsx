import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as api from './lib/api';
import type { Bundle, User } from './lib/types';
import { getSettings } from './lib/util';

// ───────── autentikasi ─────────

interface AuthValue {
  user: User | null;
  ready: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signOut: () => void;
}
const AuthCtx = createContext<AuthValue>(null as never);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!api.getToken()) {
      setReady(true);
      return;
    }
    api
      .get<User>('/auth/me')
      .then(setUser)
      .catch(() => api.setToken(null))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    const onOut = () => setUser(null);
    window.addEventListener('rakit:logout', onOut);
    return () => window.removeEventListener('rakit:logout', onOut);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      user,
      ready,
      signIn: async (email, password) => {
        const r = await api.post<{ token: string; user: User }>('/auth/login', { email, password });
        api.setToken(r.token);
        setUser(r.user);
      },
      // Mendaftar belum membuat sesi: akun baru aktif setelah email diverifikasi lewat tautan.
      signUp: async (name, email, password) => {
        await api.post('/auth/register', { name, email, password });
      },
      signOut: () => {
        api.setToken(null);
        setUser(null);
      },
    }),
    [user, ready],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

// ───────── data proyek ─────────

interface ProjectValue {
  b: Bundle;
  settings: ReturnType<typeof getSettings>;
  reload: () => Promise<void>;
}
const ProjectCtx = createContext<ProjectValue>(null as never);
export const useProject = () => useContext(ProjectCtx);

export function ProjectProvider({ id, children }: { id: string; children: (ready: boolean, error: string) => ReactNode }) {
  const [b, setB] = useState<Bundle | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      setB(await api.get<Bundle>(`/projects/${id}/bundle`));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat proyek');
    }
  }, [id]);

  useEffect(() => {
    setB(null);
    void reload();
  }, [reload]);

  const value = useMemo(() => (b ? { b, settings: getSettings(b.project), reload } : null), [b, reload]);
  if (!value) return <>{children(false, error)}</>;
  return <ProjectCtx.Provider value={value}>{children(true, '')}</ProjectCtx.Provider>;
}
