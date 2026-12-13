import { useEffect, useState } from 'react';
import { type Mode } from '@hex/engine';
import { api, ensureSession, getSession, setSession, signIn, type Session } from '../api';
import { navigate } from '../nav';
import { BRAND, HEX_PATH } from '../site';
import { message, useT } from '../i18n';
import { useStore } from '../store';
import { ModePicker } from './ModePicker';
import { LangSwitch } from './LangSwitch';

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
  const t = useT();
  const lang = useStore((x) => x.lang);
  const [session, setS] = useState<Session | null>(getSession());
  const [name, setName] = useState(session?.name ?? '');
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<Mode>('base');
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<PublicRoom[]>([]);
  const [games, setGames] = useState<FinishedGame[]>([]);

  useEffect(() => {
    document.title = `Catan · ${BRAND.name}`;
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
      // Same nickname as the saved login: reuse it, or get a fresh one if the server forgot it.
      const kept = session && session.name === name.trim() ? await ensureSession() : null;
      const s = kept ?? (await signIn(name.trim()));
      setS(s);
      return true;
    } catch (e) {
      setSession(null);
      setS(null);
      setError(message((e as Error).message, t));
      return false;
    }
  }

  async function create(isPublic: boolean) {
    if (!(await ensure())) return;
    const r = await api<{ code: string }>('/api/rooms', { settings: { mode }, isPublic });
    navigate(`/room/${r.code}`);
  }

  async function join(c: string) {
    if (!/^[A-Za-z0-9]{6}$/.test(c)) return setError(t.home.badCode);
    if (!(await ensure())) return;
    navigate(`/room/${c.toUpperCase()}`);
  }

  async function quick() {
    if (!(await ensure())) return;
    const r = await api<{ code: string }>('/api/quickmatch', { mode });
    navigate(`/room/${r.code}`);
  }

  const modeName = (m: Mode) => t.modes[m]?.name ?? m;

  return (
    <main className="home setup-page">
      <div className="topline spread">
        <nav className="crumbs">
          <a href="/" onClick={(e) => (e.preventDefault(), navigate('/'))}>
            ← {BRAND.name}
          </a>
        </nav>
        <LangSwitch />
      </div>
      <header className="play-title">
        <h1>Catan</h1>
        <a href={`${HEX_PATH}/rules`} onClick={(e) => (e.preventDefault(), navigate(`${HEX_PATH}/rules`))}>
          {t.home.howToPlay}
        </a>
      </header>
      <div className="play-layout">
        <ModePicker mode={mode} onChange={setMode} />
        <section className="room-controls">
          <label className="field">
            <span>{t.home.nickname}</span>
            <input value={name} maxLength={16} placeholder={t.home.nicknameHint} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="room-actions">
            <button className="primary" disabled={name.trim().length < 3} onClick={() => create(false)}>
              <svg viewBox="0 0 24 24" aria-hidden><path d="M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 15v2"/></svg>
              {t.home.createPrivate}
            </button>
            <button disabled={name.trim().length < 3} onClick={() => create(true)}>
              <svg viewBox="0 0 24 24" aria-hidden><path d="M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M2 12h20M12 2Q3 12 12 22Q21 12 12 2"/></svg>
              {t.home.createPublic}
            </button>
            <button disabled={name.trim().length < 3} onClick={quick}>
              <svg viewBox="0 0 24 24" aria-hidden><path d="M13 2 4 14h7l-1 8 10-13h-8z"/></svg>
              {t.home.quickMatch}
            </button>
          </div>
          <form className="code-form" onSubmit={e => { e.preventDefault(); void join(code); }}>
            <label className="field">
              <span>{t.home.roomCode}</span>
              <input value={code} maxLength={6} placeholder={t.home.roomCode} autoComplete="off" onChange={(e) => setCode(e.target.value.toUpperCase())} />
            </label>
            <button disabled={name.trim().length < 3 || code.length !== 6}>{t.home.joinCode}</button>
          </form>
          {error && <p role="alert" className="error">{error}</p>}
        </section>
      </div>

      <section className="card home-card">
        <h2>{t.home.publicRooms}</h2>
        {rooms.length === 0 && <p className="muted">{t.home.noRooms}</p>}
        <ul className="list">
          {rooms.map((r) => (
            <li key={r.code}>
              <span>
                {t.home.roomOf(r.host)} · {modeName(r.mode)} · {r.players}/4
              </span>
              <span className="row gap">
                <button disabled={name.trim().length < 3} onClick={() => join(r.code)}>{t.home.join}</button>
                <button onClick={() => navigate(`/room/${r.code}?spectate`)}>{t.home.watch}</button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {games.length > 0 && (
        <section className="card home-card">
          <h2>{t.home.myGames}</h2>
          <ul className="list">
            {games.map((g) => (
              <li key={g.gameId}>
                <span>
                  {new Date(g.endedAt).toLocaleDateString(lang)} · {modeName(g.mode)} ·{' '}
                  {g.players.map((p) => `${p.name} ${p.vp}`).join(', ')}
                </span>
                <b>{g.winner === session?.id ? t.home.won : t.home.lost}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
