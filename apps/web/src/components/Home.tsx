import { useEffect, useState } from 'react';
import { MODES, type Mode } from '@hex/engine';
import { api, getSession, setSession, signIn, type Session } from '../api';
import { navigate } from '../nav';
import { BRAND, HEX_PATH } from '../site';
import { message, useT } from '../i18n';
import { useStore } from '../store';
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
    <main className="home">
      <div className="topline spread">
        <nav className="crumbs">
          <a href="/" onClick={(e) => (e.preventDefault(), navigate('/'))}>
            ← {BRAND.name}
          </a>
        </nav>
        <LangSwitch />
      </div>
      <header className="home-hero">
        <svg viewBox="0 0 100 100" className="logo" aria-hidden>
          <polygon points="50,4 92,27 92,73 50,96 8,73 8,27" fill="#d9a441" stroke="#6b4a12" strokeWidth="4" />
          <polygon points="50,24 72,37 72,63 50,76 28,63 28,37" fill="#3f8a46" />
          <circle cx="50" cy="50" r="10" fill="#f8f1e0" />
        </svg>
        <h1>Hex Settlers</h1>
        <p>{t.home.tagline}</p>
      </header>

      <section className="card home-card">
        <label className="field">
          <span>{t.home.nickname}</span>
          <input value={name} maxLength={16} placeholder={t.home.nicknameHint} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>{t.home.mode}</span>
          <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            {MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {t.modes[m.id].name} — {m.vpTarget} {t.common.vp}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">{t.modes[mode].description}</p>
        <div className="row gap">
          <button className="primary" disabled={name.trim().length < 3} onClick={() => create(false)}>
            {t.home.createPrivate}
          </button>
          <button disabled={name.trim().length < 3} onClick={() => create(true)}>
            {t.home.createPublic}
          </button>
          <button disabled={name.trim().length < 3} onClick={quick}>
            {t.home.quickMatch}
          </button>
        </div>
        <div className="row gap join-row">
          <input value={code} maxLength={6} placeholder={t.home.roomCode} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button disabled={name.trim().length < 3 || code.length !== 6} onClick={() => join(code)}>
            {t.home.joinCode}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        <p className="small">
          <a href={`${HEX_PATH}/rules`} onClick={(e) => (e.preventDefault(), navigate(`${HEX_PATH}/rules`))}>
            {t.home.howToPlay}
          </a>
        </p>
      </section>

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
