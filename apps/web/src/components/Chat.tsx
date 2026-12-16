import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RESOURCES, type GameView, type LogFx, type Resource } from '@hex/engine';
import { useStore } from '../store';
import { getSession } from '../api';
import { EMOTES, PLAYER_COLOR, REACTIONS } from '../ui';
import { logLine, TOKEN_RE, useT } from '../i18n';
import { cardArt } from './DevelopmentCards';
import { Icon, ResIcon, type IconName } from '../art';

type LogLineData = GameView['log'][number];

/** One icon per kind of event, so the log can be scanned at a glance. */
function logIcon(l: LogLineData): IconName | null {
  const fx: LogFx | undefined = l.fx;
  if (fx) {
    switch (fx.k) {
      case 'roll': return 'dice';
      case 'gain': return 'cards';
      case 'steal': return 'robber';
      case 'discard': return 'cards';
      case 'robber': return fx.piece === 'pirate' ? 'pirate' : 'robber';
      case 'build': return fx.what;
      case 'devBuy': return 'dev';
      case 'devPlay': return fx.card === 'knight' ? 'knight' : 'dev';
      case 'plenty': return 'cards';
      case 'monopoly': return 'coins';
      case 'bank': return 'coins';
      case 'trade': return 'cards';
      case 'offer': return 'cards';
      case 'turn': return 'hourglass';
      case 'award': return 'medal';
      case 'win': return 'trophy';
    }
  }
  const t = l.text;
  if (/cloth/.test(t)) return 'cloth';
  if (/pirate/i.test(t)) return 'pirate';
  if (/must discard/.test(t)) return 'cards';
  if (/discovers|reveals|finds/.test(t)) return 'compass';
  if (/harbor/.test(t)) return 'anchor';
  if (/places a settlement/.test(t)) return 'settlement';
  if (/places a (road|ship)/.test(t)) return /ship/.test(t) ? 'ship' : 'road';
  if (/rolls/.test(t)) return 'dice';
  if (/accepts|declines|counters/.test(t)) return 'cards';
  if (/gold/.test(t)) return 'coins';
  if (/stronghold|lair/.test(t)) return 'city';
  if (/level|starts the/.test(t)) return 'column';
  if (/moves a ship/.test(t)) return 'ship';
  return null;
}

const DIE_FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A log line with player names in their colours, resources as icons and dice as faces. */
function RichText({ text, game }: { text: string; game: GameView }) {
  const t = useT();
  const names = [...game.players].sort((a, b) => b.name.length - a.name.length);
  const parts = [names.length ? `(${names.map((p) => escapeRe(p.name)).join('|')})` : null, TOKEN_RE.source].filter(Boolean);
  const re = new RegExp(parts.join('|'), 'g');
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  const clean = text.replace(/^🏆\s*/, '');
  while ((m = re.exec(clean))) {
    out.push(clean.slice(last, m.index));
    const [whole] = m;
    const k = out.length;
    const g = names.length ? 1 : 0;
    if (g && m[1]) {
      const p = names.find((x) => x.name === m![1])!;
      out.push(<b key={k} className="log-name" style={{ '--pc': PLAYER_COLOR[p.color].fill } as React.CSSProperties}>{p.name}</b>);
    } else if (m[g + 1]) {
      const r = m[g + 2] as Resource;
      out.push(<span key={k} className="log-res" title={`${m[g + 1]} ${t.res[r]}`}>{m[g + 1]}<ResIcon r={r} size="1.15em" title={t.res[r]} /></span>);
    } else if (m[g + 3]) {
      const r = m[g + 3] as Resource;
      out.push(<ResIcon key={k} r={r} size="1.15em" title={t.res[r]} />);
    } else if (m[g + 4]) {
      out.push(<span key={k}><span className="log-dice" role="img" title={`${m[g + 4]} + ${m[g + 5]}`} aria-label={`${m[g + 4]} + ${m[g + 5]}`}>{DIE_FACE[+m[g + 4]]}{DIE_FACE[+m[g + 5]]}</span> <b>{m[g + 6]}</b></span>);
    } else out.push(whole);
    last = m.index + whole.length;
  }
  out.push(clean.slice(last));
  return <>{out}</>;
}

export function LogLine({ line, game }: { line: LogLineData; game: GameView }) {
  const t = useT();
  const fx = line.fx;
  const icon = logIcon(line);
  const steal = fx?.k === 'steal' && (fx.from === game.me || fx.to === game.me) ? (fx.from === game.me ? 'bad' : 'good') : '';
  const seven = fx?.k === 'roll' && fx.dice[0] + fx.dice[1] === 7 ? 'bad' : '';
  return (
    <div className={`log-line event-${fx?.k ?? 'note'} ${steal || seven}`}>
      <span className="log-icon" aria-hidden>
        {fx?.k === 'devPlay' ? <img className="logged-card" src={cardArt(fx.card)} alt="" /> : icon ? <Icon name={icon} size={20} /> : '•'}
      </span>
      <span className="log-text"><RichText text={logLine(line.text, t)} game={game} /></span>
    </div>
  );
}

export function ChatPanel() {
  const { chat, emit, muted, toggleMute, room } = useStore();
  const t = useT();
  const c = t.chat;
  const myId = getSession()?.id;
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
            <ChatLine key={m.id} m={m} mine={m.from === myId} />
          ))}
        {chat.length === 0 && <div className="muted small">{c.noMessages}</div>}
      </div>
      <div className="reactions" aria-label={c.reactions}>
        {REACTIONS.map((e) => (
          <button key={e} className="reaction" onClick={() => send(e, true)} aria-label={c.sendEmoji(e)}>
            {e}
          </button>
        ))}
      </div>
      <div className="emotes">
        {EMOTES.map((e, i) => (
          <button key={e.icon} className="chip" onClick={() => send(`${e.icon} ${c.emotes[i]}`, true)}>
            <span aria-hidden>{e.icon}</span> {c.emotes[i]}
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
        <input value={text} maxLength={200} placeholder={c.message} onChange={(e) => setText(e.target.value)} aria-label={c.chatMessage} />
        <button className="send" aria-label={c.send} title={c.sendShort}>➤</button>
      </form>
      {room && room.seats.length > 1 && (
        <details className="small">
          <summary>🔇 {c.mute}</summary>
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

function ChatLine({ m, mine }: { m: ReturnType<typeof useStore.getState>['chat'][number]; mine: boolean }) {
  const seat = useStore((s) => s.room?.seats.find((x) => x.id === m.from));
  const c = seat ? PLAYER_COLOR[seat.color] : null;
  const onlyEmoji = m.emote && REACTIONS.includes(m.text);
  return (
    <div className={`chat-msg ${m.emote ? 'emote' : ''} ${mine ? 'mine' : ''} ${onlyEmoji ? 'big' : ''}`}>
      <span className="chat-avatar" style={c ? { background: c.fill, borderColor: c.stroke, color: c.text } : undefined} aria-hidden>
        {seat?.bot ? '🤖' : seat ? m.name.slice(0, 1).toUpperCase() : '👁'}
      </span>
      <span className="chat-body">
        <b className="chat-name">{m.name}</b>
        <span className="chat-text">{m.text}</span>
      </span>
    </div>
  );
}

/** Chat messages arrived since the chat tab was last open (yours don't count). */
export function useUnreadChat(open: boolean) {
  const { chat, muted } = useStore();
  const myId = getSession()?.id;
  const [read, setRead] = useState(chat.length);
  useEffect(() => {
    if (open) setRead(chat.length);
  }, [open, chat.length]);
  return chat.slice(read).filter((m) => m.from !== myId && !muted.includes(m.from)).length;
}

export function SidePanel({ game, onClose, onTab }: { game: GameView; onClose: () => void; onTab?: (t: 'log' | 'chat') => void }) {
  const [tab, setTabState] = useState<'log' | 'chat'>('log');
  const setTab = (t: 'log' | 'chat') => (setTabState(t), onTab?.(t));
  const unread = useUnreadChat(tab === 'chat');
  const logRef = useRef<HTMLDivElement>(null);
  const t = useT();
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [game.log.at(-1)?.n, tab]);
  return (
    <div className="side-inner">
      <div className="tabs">
        <button className={tab === 'log' ? 'selected' : ''} onClick={() => setTab('log')}>
          <Icon name="cards" size={20} /> {t.chat.log}
        </button>
        <button className={tab === 'chat' ? 'selected' : ''} onClick={() => setTab('chat')}>
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden><path d="M3 4h18v13H9l-6 4ZM7 9h10M7 13h6"/></svg> {t.chat.chat}
          {unread > 0 && <span className="badge-count" aria-label={t.chat.unread(unread)}>{unread}</span>}
        </button>
        <button className="show-mobile" onClick={onClose} aria-label={t.chat.closePanel}>
          ✕
        </button>
      </div>
      {tab === 'log' ? (
        <div className="log" ref={logRef}>
          {game.log.map((l) => (
            <LogLine key={l.n} line={l} game={game} />
          ))}
        </div>
      ) : (
        <ChatPanel />
      )}
      <div className="bank small muted" aria-label={t.chat.bank}>
        <Icon name="column" size={21} />
        {RESOURCES.map((r) => (
          <span key={r} className="bank-res" title={t.chat.inBank(t.res[r])}>
            <ResIcon r={r} size="1.1em" title={t.res[r]} />
            {game.bank[r]}
          </span>
        ))}
        <span className="bank-res" title={t.chat.devLeft}><Icon name="dev" size="1.1em" />{game.devDeckCount}</span>
      </div>
    </div>
  );
}
