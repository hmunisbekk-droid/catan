export interface Session {
  token: string;
  id: string;
  name: string;
}

const KEY = 'hex-settlers-session';

export function getSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}

export function setSession(s: Session | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const s = getSession();
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: `Bearer ${s.token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Make sure there is a valid guest session; returns null if a nickname is needed. */
export async function ensureSession(): Promise<Session | null> {
  const s = getSession();
  if (!s) return null;
  try {
    await api('/api/me');
    return s;
  } catch {
    setSession(null);
    return null;
  }
}

export async function signIn(name: string): Promise<Session> {
  const s = await api<Session>('/api/guest', { name });
  setSession(s);
  return s;
}
