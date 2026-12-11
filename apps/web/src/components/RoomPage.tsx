import { useEffect, useState } from 'react';
import { ensureSession, signIn, type Session } from '../api';
import { navigate } from '../nav';
import { HEX_PATH } from '../site';
import { useStore } from '../store';
import { Lobby } from './Lobby';
import { Game } from './Game';

export function RoomPage({ code, spectate }: { code: string; spectate: boolean }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const { room, game, notFound, join, leave } = useStore();

  useEffect(() => {
    ensureSession().then(setSession);
  }, []);

  useEffect(() => {
    if (!session) return;
    join(code, spectate);
    return () => {
      useStore.getState().socket?.disconnect();
    };
  }, [session, code, spectate, join]);

  if (session === undefined) return <div className="center muted">Loading…</div>;

  if (!session) {
    return (
      <main className="center">
        <form
          className="card home-card"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              setSession(await signIn(name.trim()));
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          <h2>Join room {code}</h2>
          <label className="field">
            <span>Nickname</span>
            <input autoFocus value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="primary" disabled={name.trim().length < 3}>
            Join
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="center">
        <div className="card home-card">
          <h2>Room {code} not found</h2>
          <button onClick={() => navigate(HEX_PATH)}>Back home</button>
        </div>
      </main>
    );
  }

  if (!room) return <div className="center muted">Connecting to room {code}…</div>;

  const exit = () => {
    leave();
    navigate(HEX_PATH);
  };

  if (room.status === 'lobby' || !game) return <Lobby me={session.id} onExit={exit} />;
  return <Game onExit={exit} />;
}
