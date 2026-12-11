import { useEffect, useState } from 'react';
import { MODES, type Mode } from '@hex/engine';
import { api, getSession, setSession, signIn, type Session } from '../api';
import { navigate } from '../nav';
import { BRAND, HEX_PATH } from '../site';

interface PublicRoom {
  code: string;
  mode: Mode;
  players: number;
  host: string;
}

interface FinishedGame {
  gameId: string;
  room: string;
  mode: Mode;
  endedAt: number;
  winner: string | null;
  players: { id: string; name: string; vp: number }[];
}

export function Home() {
  const [session, setS] = useState<Session | null>(getSession());
  const [name, setName] = useState(session?.name ?? '');
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<Mode>('base');
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<PublicRoom[]>([]);
  const [games, setGames] = useState<FinishedGame[]>([]);

  useEffect(() => {
    document.title = `Hex Settlers · ${BRAND.name}`;
  }, []);

  useEffect(() => {
    const load = () => api<PublicRoom[]>('/api/rooms?public=true').then(setRooms).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (session) api<FinishedGame[]>('/api/users/me/games').then(setGames).catch(() => setGames([]));
  }, [session]);

  async function ensure(): Promise<boolean> {
    setError('');
    try {
      if (session && session.name === name.trim()) {
        await api('/api/me');
        return true;
      }
      const s = await signIn(name.trim());
      setS(s);
      return true;
    } catch (e) {
      setSession(null);
      setS(null);
      setError((e as Error).message);
      return false;
    }
  }

  async function create(isPublic: boolean) {
    if (!(await ensure())) return;
    const r = await api<{ code: string }>('/api/rooms', { settings: { mode }, isPublic });
    navigate(`/room/${r.code}`);
  }

  async function join(c: string) {
    if (!/^[A-Za-z0-9]{6}$/.test(c)) return setError('Room codes have 6 characters.');
    if (!(await ensure())) return;
    navigate(`/room/${c.toUpperCase()}`);
  }

  async function quick() {
    if (!(await ensure())) return;
    const r = await api<{ code: string }>('/api/quickmatch', { mode });
    navigate(`/room/${r.code}`);
  }

  const modeName = (m: Mode) => MODES.find((x) => x.id === m)?.name ?? m;

  return (
    <main className="home">
      <nav className="crumbs">
        <a href="/" onClick={(e) => (e.preventDefault(), navigate('/'))}>
          ← {BRAND.name}
        </a>
      </nav>
      <header className="home-hero">
        <svg viewBox="0 0 100 100" className="logo" aria-hidden>
          <polygon points="50,4 92,27 92,73 50,96 8,73 8,27" fill="#d9a441" stroke="#6b4a12" strokeWidth="4" />
          <polygon points="50,24 72,37 72,63 50,76 28,63 28,37" fill="#3f8a46" />
          <circle cx="50" cy="50" r="10" fill="#f8f1e0" />
        </svg>
        <h1>Hex Settlers</h1>
        <p>Settle, trade and sail. Real-time with 3–4 friends.</p>
      </header>

      <section className="card home-card">
        <label className="field">
          <span>Nickname</span>
          <input value={name} maxLength={16} placeholder="3–16 characters" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Game mode</span>
          <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            {MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} — {m.vpTarget} VP
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">{MODES.find((m) => m.id === mode)?.description}</p>
        <div className="row gap">
          <button className="primary" disabled={name.trim().length < 3} onClick={() => create(false)}>
            Create private room
          </button>
          <button disabled={name.trim().length < 3} onClick={() => create(true)}>
            Create public room
          </button>
          <button disabled={name.trim().length < 3} onClick={quick}>
            Quick match
          </button>
        </div>
        <div className="row gap join-row">
          <input value={code} maxLength={6} placeholder="Room code" onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button disabled={name.trim().length < 3 || code.length !== 6} onClick={() => join(code)}>
            Join with code
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        <p className="small">
          <a href={`${HEX_PATH}/rules`} onClick={(e) => (e.preventDefault(), navigate(`${HEX_PATH}/rules`))}>
            How to play →
          </a>
        </p>
      </section>

      <section className="card home-card">
        <h2>Public rooms</h2>
        {rooms.length === 0 && <p className="muted">No open public rooms. Create one or use Quick match.</p>}
        <ul className="list">
          {rooms.map((r) => (
            <li key={r.code}>
              <span>
                <b>{r.host}</b>'s room · {modeName(r.mode)} · {r.players}/4
              </span>
              <span className="row gap">
                <button disabled={name.trim().length < 3} onClick={() => join(r.code)}>Join</button>
                <button onClick={() => navigate(`/room/${r.code}?spectate`)}>Watch</button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {games.length > 0 && (
        <section className="card home-card">
          <h2>My games</h2>
          <ul className="list">
            {games.map((g) => (
              <li key={g.gameId}>
                <span>
                  {new Date(g.endedAt).toLocaleDateString()} · {modeName(g.mode)} ·{' '}
                  {g.players.map((p) => `${p.name} ${p.vp}`).join(', ')}
                </span>
                <b>{g.winner === session?.id ? 'Won' : 'Lost'}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
