import { useEffect, useState } from 'react';
import { ensureSession, signIn, type Session } from '../api';
import { navigate } from '../nav';
import { HEX_PATH } from '../site';
import { useStore } from '../store';
import { Lobby } from './Lobby';
import { Game } from './Game';
import { message, useT } from '../i18n';
import { LangSwitch } from './LangSwitch';

export function RoomPage({ code, spectate }: { code: string; spectate: boolean }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const { room, game, notFound, join, leave } = useStore();
  const t = useT();
  const corner = <LangSwitch className="lang-corner" />;

  useEffect(() => {
    ensureSession().then(setSession);
  }, []);

  useEffect(() => {
    if (!session) return;
    join(code, spectate);
    return () => {
      // Going elsewhere from a lobby gives the seat up at once (an empty lobby disappears).
      // Closing the tab is handled by the server after a short wait, so a reload keeps the seat.
      const { room, leave } = useStore.getState();
      if (room?.status === 'lobby') leave();
      else useStore.getState().socket?.disconnect();
    };
  }, [session, code, spectate, join]);

  if (session === undefined) return <div className="center muted">{t.common.loading}</div>;

  if (!session) {
    return (
      <main className="center">
        {corner}
        <form
          className="card home-card"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              setSession(await signIn(name.trim()));
            } catch (err) {
              setError(message((err as Error).message, t));
            }
          }}
        >
          <h2>{t.room.joinTitle(code)}</h2>
          <label className="field">
            <span>{t.home.nickname}</span>
            <input autoFocus value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="primary" disabled={name.trim().length < 3}>
            {t.room.join}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="center">
        {corner}
        <div className="card home-card">
          <h2>{t.room.notFound(code)}</h2>
          <button onClick={() => navigate(HEX_PATH)}>{t.room.backHome}</button>
        </div>
      </main>
    );
  }

  if (!room) return <div className="center muted">{t.room.connecting(code)}</div>;

  const exit = () => {
    leave();
    navigate(HEX_PATH);
  };

  if (room.status === 'lobby' || !game) return <Lobby me={session.id} onExit={exit} />;
  return <Game onExit={exit} />;
}
