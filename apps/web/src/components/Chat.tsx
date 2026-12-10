import { useEffect, useRef, useState } from 'react';
import type { GameView } from '@hex/engine';
import { useStore } from '../store';
import { EMOTES } from '../ui';

export function ChatPanel() {
  const { chat, emit, muted, toggleMute, room } = useStore();
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chat.length]);
  const send = (t: string, emote = false) => {
    if (!t.trim()) return;
    emit('chat:send', { text: t, emote });
    setText('');
  };
  return (
    <div className="chat">
      <div className="chat-list" ref={listRef} aria-live="polite">
        {chat
          .filter((m) => !muted.includes(m.from))
          .map((m) => (
            <div key={m.id} className={`chat-msg ${m.emote ? 'emote' : ''}`}>
              <b>{m.name}:</b> {m.text}
            </div>
          ))}
        {chat.length === 0 && <div className="muted small">No messages yet.</div>}
      </div>
      <div className="emotes">
        {EMOTES.map((e) => (
          <button key={e} className="chip" onClick={() => send(e, true)}>
            {e}
          </button>
        ))}
      </div>
      <form
        className="row gap"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input value={text} maxLength={200} placeholder="Message" onChange={(e) => setText(e.target.value)} aria-label="Chat message" />
        <button>Send</button>
      </form>
      {room && room.seats.length > 1 && (
        <details className="small">
          <summary>Mute players</summary>
          {room.seats.map((s) => (
            <label key={s.id} className="small" style={{ display: 'block' }}>
              <input type="checkbox" checked={muted.includes(s.id)} onChange={() => toggleMute(s.id)} /> {s.name}
            </label>
          ))}
        </details>
      )}
    </div>
  );
}

export function SidePanel({ game, onClose }: { game: GameView; onClose: () => void }) {
  const [tab, setTab] = useState<'log' | 'chat'>('log');
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [game.log.length, tab]);
  return (
    <div className="side-inner">
      <div className="tabs">
        <button className={tab === 'log' ? 'selected' : ''} onClick={() => setTab('log')}>
          Game log
        </button>
        <button className={tab === 'chat' ? 'selected' : ''} onClick={() => setTab('chat')}>
          Chat
        </button>
        <button className="show-mobile" onClick={onClose} aria-label="Close panel">
          ✕
        </button>
      </div>
      {tab === 'log' ? (
        <div className="log" ref={logRef}>
          {game.log.map((l) => (
            <div key={l.n} className="log-line">
              {l.text}
            </div>
          ))}
        </div>
      ) : (
        <ChatPanel />
      )}
      <div className="bank small muted">
        Bank:{' '}
        {Object.entries(game.bank)
          .map(([r, n]) => `${r} ${n}`)
          .join(' · ')}{' '}
        · dev cards {game.devDeckCount}
      </div>
    </div>
  );
}
