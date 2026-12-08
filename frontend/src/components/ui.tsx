import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../lib/icons';
import { initials } from '../lib/util';
import type { Member } from '../lib/types';

// ───────── toast ─────────

interface ToastItem {
  id: number;
  text: string;
  err?: boolean;
}
const ToastCtx = createContext<(text: string, err?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const push = useCallback((text: string, err?: boolean) => {
    const id = ++seq.current;
    setItems((xs) => [...xs, { id, text, err }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), err ? 5000 : 2800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.err ? 'err' : ''}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Jalankan aksi async; tampilkan galat sebagai toast. */
export function useAction() {
  const toast = useToast();
  return useCallback(
    async <T,>(fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> => {
      try {
        const r = await fn();
        if (okMsg) toast(okMsg);
        return r;
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Terjadi kesalahan', true);
        return undefined;
      }
    },
    [toast],
  );
}

// ───────── modal ─────────

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <Icon name="x" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Confirm({
  title,
  body,
  confirmLabel = 'Hapus',
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">{body}</p>
      <div className="modal-foot">
        <button className="btn ghost" onClick={onClose}>
          Batal
        </button>
        <button
          className="btn danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

// ───────── elemen kecil ─────────

export function Avatar({ name, color, size = 32 }: { name: string; color?: string; size?: number }) {
  return (
    <span
      className="avatar"
      style={{ ['--s' as string]: `${size}px`, background: color ?? 'var(--primary)' }}
      title={name}
      aria-label={name}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ members, max = 4 }: { members: Member[]; max?: number }) {
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  return (
    <span className="avatars">
      {shown.map((m) => (
        <Avatar key={m.id} name={m.name} color={m.color} size={28} />
      ))}
      {extra > 0 && (
        <span className="avatar" style={{ ['--s' as string]: '28px', background: 'var(--ink-3)' }}>
          +{extra}
        </span>
      )}
    </span>
  );
}

export function Progress({ pct, color }: { pct: number; color?: string }) {
  const v = Math.max(0, Math.min(100, pct));
  return (
    <div className="progress" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${v}%`, ['--c' as string]: color }} />
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}

export function Spinner() {
  return (
    <div className="center-screen">
      <div className="spinner" role="status" aria-label="Memuat" />
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <span className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </span>
  );
}

export function Tile({
  tone,
  icon,
  label,
  value,
  note,
  to,
  onClick,
}: {
  tone: 't-purple' | 't-green' | 't-blue' | 't-orange' | 't-pink' | 't-indigo';
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  value: ReactNode;
  note?: ReactNode;
  to?: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <div className="tile-top">
        <span className="tile-icon">
          <Icon name={icon} size={20} />
        </span>
        {(to || onClick) && (
          <span className="tile-arrow">
            <Icon name="arrowUpRight" size={16} />
          </span>
        )}
      </div>
      <div style={{ position: 'relative', zIndex: 1 }}>
        <div className="tile-label">{label}</div>
        <div className="tile-value">{value}</div>
        {note && <div className="tile-note">{note}</div>}
      </div>
    </>
  );
  if (to)
    return (
      <Link to={to} className={`tile ${tone}`}>
        {inner}
      </Link>
    );
  if (onClick)
    return (
      <button className={`tile ${tone}`} onClick={onClick}>
        {inner}
      </button>
    );
  return <div className={`tile ${tone}`}>{inner}</div>;
}
