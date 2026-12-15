import { useEffect, useRef } from 'react';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Retour à l'accueil (remplacé dans la version de démonstration, qui n'a pas de page d'accueil). */
export const nav = {
  home: () => {
    window.location.href = '/';
  },
};

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? 'GET',
    credentials: 'same-origin',
    headers: opts.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    nav.home();
    throw new ApiError('Session expirée', 401);
  }
  if (!res.ok) throw new ApiError(data.error ?? 'Une erreur est survenue', res.status);
  return data as T;
}

/** Abonnement aux mises à jour en direct ; `onEvent` est appelé à chaque changement côté serveur. */
export function useLiveEvents(onEvent: (e: { channel: string; type: string }) => void) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      source = new EventSource('/api/events');
      source.onmessage = (m) => {
        try {
          cb.current(JSON.parse(m.data));
        } catch {
          /* ignore */
        }
      };
      source.onerror = () => {
        source?.close();
        retry = setTimeout(connect, 5000);
      };
    };
    connect();
    return () => {
      source?.close();
      clearTimeout(retry);
    };
  }, []);
}

/** Regroupe plusieurs événements rapprochés en un seul rechargement. */
export function debounce(fn: () => void, ms = 400) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(t);
    t = setTimeout(fn, ms);
  };
}

export const stars = (n: number | null | undefined) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');

export function formatDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return d.toLocaleDateString('fr-FR', withTime ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'long', year: 'numeric' });
}

export function relative(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "à l'instant";
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)} h`;
  return formatDate(iso, true);
}

export function yearRange(start: string | null, end: string | null): string {
  const y = (s: string | null) => (s ? new Date(s).getFullYear() : null);
  const a = y(start);
  const b = y(end);
  if (!a && !b) return '';
  return `${a ?? '?'} – ${b ?? "aujourd'hui"}`;
}
