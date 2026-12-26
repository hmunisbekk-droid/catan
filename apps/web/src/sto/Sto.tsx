// 101's pages: /101 (start or join), /101/rules, /101/table/CODE (lobby and game).
import { useEffect, useRef, useState } from 'react';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  POINTS,
  SUITS,
  TURN_CHOICES,
  rankOf,
  suitOf,
  type Card,
  type LogEntry,
  type Suit,
  type View,
} from '@hex/sto';
import { api, ensureSession, getSession, setSession, signIn, type Session } from '../api';
import { navigate } from '../nav';
import { BRAND } from '../site';
import { message } from '../i18n';
import { useStore } from '../store';
import { LangSwitch } from '../components/LangSwitch';
import { useSto, type StoRoomInfo } from './store';
import { useS, type StoDict } from './words';
import './sto.css';

export const STO_PATH = '/101';

const link = (path: string) => (e: React.MouseEvent) => {
  e.preventDefault();
  navigate(path);
};

export const SUIT_SIGN: Record<Suit, string> = { S: '♠', C: '♣', D: '♦', H: '♥' };
const red = (s: Suit) => s === 'D' || s === 'H';
/** '10H' → '10♥' */
export const cardName = (c: Card) => rankOf(c) + SUIT_SIGN[suitOf(c)];

/** Routes inside /101. */
export function StoSite({ path }: { path: string }) {
  const room = path.match(/^\/101\/table\/([A-Za-z0-9]{6})/);
  if (room) return <StoRoomPage code={room[1].toUpperCase()} />;
  if (/^\/101\/rules\/?$/.test(path)) return <StoRules />;
  return <StoHome />;
}

function Top({ back = '/', label = BRAND.name }: { back?: string; label?: string }) {
  return (
    <div className="st-top">
      <a href={back} onClick={link(back)}>← {label}</a>
      <LangSwitch />
    </div>
  );
}

/** A playing card drawn in CSS. */
function CardFace({ card, small }: { card: Card; small?: boolean }) {
  const s = suitOf(card);
  return (
    <span className={`st-face ${red(s) ? 'red' : ''} ${small ? 'small' : ''}`}>
      <span className="st-corner">{rankOf(card)}<br />{SUIT_SIGN[s]}</span>
      <span className="st-pip" aria-hidden>{SUIT_SIGN[s]}</span>
    </span>
  );
}

// ------------------------------------------------------------------ home

function StoHome() {
  const t = useS();
  const [session, setS] = useState<Session | null>(getSession());
  const [name, setName] = useState(session?.name ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<{ code: string; players: number; host: string }[]>([]);
  useEffect(() => {
    document.title = `${t.name} · ${BRAND.name}`;
  }, [t]);
  useEffect(() => {
    const load = () => api<typeof rooms>('/api/101/rooms').then(setRooms).catch(() => {});
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, []);

  async function ensure() {
    setError('');
    try {
      const kept = session && session.name === name.trim() ? await ensureSession() : null;
      setS(kept ?? (await signIn(name.trim())));
      return true;
    } catch (e) {
      setSession(null);
      setS(null);
      setError(message((e as Error).message));
      return false;
    }
  }
  async function create(isPublic: boolean) {
    if (!(await ensure())) return;
    const r = await api<{ code: string }>('/api/101/rooms', { isPublic });
    navigate(`${STO_PATH}/table/${r.code}`);
  }
  async function join(c: string) {
    if (!/^[A-Za-z0-9]{6}$/.test(c)) return setError(t.badCode);
    if (!(await ensure())) return;
    navigate(`${STO_PATH}/table/${c.toUpperCase()}`);
  }
  const okName = name.trim().length >= 3;

  return (
    <main className="st st-home">
      <Top />
      <header className="st-hero">
        <img src="/101/cover.svg" alt="" />
        <div>
          <h1>{t.name}</h1>
          <p className="st-tag">{t.tagline}</p>
          <a href={`${STO_PATH}/rules`} onClick={link(`${STO_PATH}/rules`)}>{t.howToPlay} →</a>
        </div>
      </header>
      <section className="st-card">
        <label className="st-field">
          <span>{t.nickname}</span>
          <input value={name} maxLength={16} placeholder={t.nicknameHint} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="st-actions">
          <button className="st-primary" disabled={!okName} onClick={() => create(false)}>{t.createPrivate}</button>
          <button disabled={!okName} onClick={() => create(true)}>{t.createPublic}</button>
        </div>
        <form className="st-code" onSubmit={(e) => (e.preventDefault(), void join(code))}>
          <label className="st-field">
            <span>{t.roomCode}</span>
            <input value={code} maxLength={6} autoComplete="off" placeholder={t.roomCode} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </label>
          <button disabled={!okName || code.length !== 6}>{t.joinCode}</button>
        </form>
        {error && <p role="alert" className="st-error">{error}</p>}
      </section>
      <section className="st-card">
        <h2>{t.publicRooms}</h2>
        {rooms.length === 0 ? <p className="st-muted">{t.noRooms}</p> : (
          <ul className="st-list">
            {rooms.map((r) => (
              <li key={r.code}>
                <span>{t.roomOf(r.host)} · {r.players}/{MAX_PLAYERS}</span>
                <button disabled={!okName} onClick={() => join(r.code)}>{t.join}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

// ------------------------------------------------------------------ rules

function StoRules() {
  const t = useS();
  useEffect(() => {
    document.title = `${t.rules.title} · ${BRAND.name}`;
  }, [t]);
  return (
    <main className="st st-rules">
      <Top back={STO_PATH} label={t.name} />
      <h1>{t.rules.title}</h1>
      <p className="st-lead">{t.rules.intro}</p>
      <div className="st-sample" aria-hidden>
        {['QH', '6S', '7D', 'KS', 'AC'].map((c) => <CardFace key={c} card={c} />)}
      </div>
      {t.rules.sections.map(([h, p]) => (
        <section key={h} className="st-card"><h2>{h}</h2><p>{p}</p></section>
      ))}
      <p><a className="st-button" href={STO_PATH} onClick={link(STO_PATH)}>{t.name} →</a></p>
    </main>
  );
}

// ------------------------------------------------------------------ table page

function StoRoomPage({ code }: { code: string }) {
  const t = useS();
  const [session, setS] = useState<Session | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const { room, game, notFound, join } = useSto();

  useEffect(() => {
    ensureSession().then(setS);
  }, []);
  useEffect(() => {
    if (!session) return;
    join(code);
    return () => {
      const st = useSto.getState();
      if (st.room?.status === 'lobby') st.leave();
      else st.disconnect();
    };
  }, [session, code, join]);
  useEffect(() => {
    document.title = `${t.name} ${code} · ${BRAND.name}`;
  }, [t, code]);

  const exit = () => {
    useSto.getState().leave();
    navigate(STO_PATH);
  };

  if (session === undefined) return <main className="st st-center" />;
  if (!session) {
    return (
      <main className="st st-center">
        <Top back={STO_PATH} label={t.name} />
        <form className="st-card" onSubmit={async (e) => {
          e.preventDefault();
          try {
            setS(await signIn(name.trim()));
          } catch (err) {
            setError(message((err as Error).message));
          }
        }}>
          <h2>{t.joinTitle(code)}</h2>
          <label className="st-field">
            <span>{t.nickname}</span>
            <input autoFocus value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="st-primary" disabled={name.trim().length < 3}>{t.join}</button>
          {error && <p className="st-error">{error}</p>}
        </form>
      </main>
    );
  }
  if (notFound) {
    return (
      <main className="st st-center">
        <div className="st-card">
          <h2>{t.notFound(code)}</h2>
          <button onClick={() => navigate(STO_PATH)}>{t.backHome}</button>
        </div>
      </main>
    );
  }
  if (!room) return <main className="st st-center"><p className="st-muted">{t.connecting(code)}</p></main>;
  if (room.status === 'lobby' || !game) return <StoLobby room={room} me={session.id} onExit={exit} />;
  return <StoTable room={room} game={game} me={session.id} onExit={exit} />;
}

// ------------------------------------------------------------------ lobby

function Choice<T extends string | number | boolean>({ label, value, choices, disabled, change }: {
  label: string; value: T; choices: [T, string][]; disabled: boolean; change: (v: T) => void;
}) {
  return (
    <fieldset className="st-choice" disabled={disabled}>
      <legend>{label}</legend>
      <div>
        {choices.map(([v, text]) => (
          <button key={String(v)} aria-pressed={v === value} onClick={() => v !== value && change(v)}>{text}</button>
        ))}
      </div>
    </fieldset>
  );
}

function StoLobby({ room, me, onExit }: { room: StoRoomInfo; me: string; onExit: () => void }) {
  const t = useS();
  const emit = useSto((s) => s.emit);
  const [copied, setCopied] = useState(false);
  const isHost = room.hostId === me;
  const mine = room.seats.find((s) => s.id === me);
  const n = room.seats.length;
  const s = room.settings;
  const set = (patch: Partial<typeof s>) => emit('sto:settings', { settings: { ...s, ...patch } });
  const canStart = n >= MIN_PLAYERS && n <= MAX_PLAYERS && room.seats.every((x) => x.ready);
  const url = `${location.origin}${STO_PATH}/table/${room.code}`;

  return (
    <main className="st st-lobby">
      <div className="st-top">
        <button className="st-ghost" onClick={onExit}>← {t.leave}</button>
        <LangSwitch />
      </div>
      <section className="st-card st-roomhead">
        <div>
          <div className="st-muted">{t.lobby.code}</div>
          <div className="st-roomcode">{room.code}</div>
        </div>
        <button onClick={() => {
          navigator.clipboard?.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}>{copied ? t.lobby.copied : t.lobby.copyLink}</button>
      </section>

      <section className="st-card">
        <h2>{t.lobby.players(n)}</h2>
        <ul className="st-seats">
          {room.seats.map((x) => (
            <li key={x.id} className={x.connected ? '' : 'away'}>
              <span className="st-avatar" aria-hidden>{x.bot ? '🤖' : x.name.slice(0, 1).toUpperCase()}</span>
              <span className="st-seatname">
                {x.name}
                {x.id === me && <em> ({t.you})</em>}
                {x.id === room.hostId && <span className="st-pill">{t.lobby.host}</span>}
                {x.bot && <span className="st-pill dim">{t.lobby.bot}</span>}
                {!x.connected && <span className="st-pill dim">{t.lobby.away}</span>}
              </span>
              <span className={x.ready ? 'st-ok' : 'st-muted'}>{x.ready ? t.lobby.ready : t.lobby.notReady}</span>
              {isHost && x.id !== me && <button className="st-ghost small" onClick={() => emit('sto:kick', { playerId: x.id })}>{t.lobby.remove}</button>}
            </li>
          ))}
        </ul>
        {n < MIN_PLAYERS && <p className="st-muted">{t.lobby.need}</p>}
        <div className="st-actions">
          {isHost && n < MAX_PLAYERS && <button onClick={() => emit('sto:addBot')}>🤖 {t.lobby.addBot}</button>}
          {mine && (
            <button className={mine.ready ? '' : 'st-primary'} onClick={() => emit('sto:ready', { ready: !mine.ready })}>
              {mine.ready ? t.lobby.notYet : t.lobby.imReady}
            </button>
          )}
          {isHost && <button className="st-primary" disabled={!canStart} onClick={() => emit('sto:start')}>{t.lobby.start}</button>}
        </div>
      </section>

      <section className="st-card">
        <h2>{t.lobby.settings}</h2>
        <Choice label={t.lobby.hand} value={s.handSize} disabled={!isHost} change={(v) => set({ handSize: v })} choices={[[4, t.lobby.cards(4)], [5, t.lobby.cards(5)]]} />
        <Choice label={t.lobby.turn} value={s.turnMs} disabled={!isHost} change={(v) => set({ turnMs: v })} choices={TURN_CHOICES.map((v) => [v, t.lobby.secs(v / 1000)])} />
        <Choice label={t.lobby.visibility} value={room.isPublic} disabled={!isHost} change={(v) => emit('sto:settings', { isPublic: v })} choices={[[false, t.lobby.private], [true, t.lobby.public]]} />
      </section>

      <StoChatPanel />
    </main>
  );
}

// ------------------------------------------------------------------ the table

function useCountdown(endsAt: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

function logText(e: LogEntry, t: StoDict, name: (id: string) => string): string {
  switch (e.k) {
    case 'round': return t.log.round(e.round);
    case 'play': return e.suit ? t.log.queen(name(e.id), cardName(e.card), SUIT_SIGN[e.suit]) : t.log.play(name(e.id), cardName(e.card));
    case 'draw': return t.log.draw(name(e.id));
    case 'pass': return t.log.pass(name(e.id));
    case 'skip': return t.log.skip(name(e.id), e.draw);
    case 'reshuffle': return t.log.reshuffle;
    case 'won': return t.log.won(name(e.id), e.bonus);
    case 'reset': return t.log.reset(name(e.id));
    case 'out': return t.log.out(name(e.id), e.score);
    case 'win': return t.log.win(e.id ? name(e.id) : '?');
  }
}

const handPoints = (hand: Card[]) => hand.reduce((s, c) => s + (c === 'KS' ? 40 : POINTS[rankOf(c)]), 0);

function StoTable({ room, game: g, me, onExit }: { room: StoRoomInfo; game: View; me: string; onExit: () => void }) {
  const t = useS();
  const { act, emit } = useSto();
  const ask = useStore((s) => s.ask);
  const left = useCountdown(g.endsAt);
  const [queen, setQueen] = useState<Card | null>(null);
  useEffect(() => setQueen(null), [g.version]);
  const name = (id: string) => g.players.find((p) => p.id === id)?.name ?? '?';
  const meP = g.players.find((p) => p.id === g.me);
  const myTurn = g.turn === g.me && g.phase === 'play';
  // Opponents in seat order, starting after me.
  const at = Math.max(0, g.players.findIndex((p) => p.id === g.me));
  const others = [...g.players.slice(at + 1), ...g.players.slice(0, at)].filter((p) => p.id !== g.me);

  const play = (c: Card) => {
    if (!g.playable.includes(c)) return;
    if (rankOf(c) === 'Q') return setQueen(c);
    act({ type: 'play', card: c });
  };
  const leave = async () => {
    if (g.phase === 'over' || !meP || meP.out || (await ask(t.leaveAsk))) onExit();
  };

  const status = g.phase !== 'play' ? '' : myTurn ? (g.cover ? t.table.cover : t.table.yourTurn) : g.cover ? t.table.theyCover(name(g.turn)) : t.table.theirTurn(name(g.turn));

  return (
    <main className="st st-game">
      <header className="st-bar">
        <button className="st-ghost" onClick={leave}>← {t.leave}</button>
        <b>{t.table.round(g.round)}</b>
        <LangSwitch />
      </header>

      <section className="st-others">
        {others.map((p) => (
          <div key={p.id} className={`st-opp ${p.id === g.turn && g.phase === 'play' ? 'turn' : ''} ${p.out ? 'out' : ''}`}>
            <div className="st-backs" aria-label={t.table.cardsLeft(p.cards)}>
              {Array.from({ length: Math.min(p.cards, 8) }, (_, i) => <span key={i} className="st-back mini" />)}
              <small>{p.cards}</small>
            </div>
            <div className="st-oppname">{p.bot ? '🤖 ' : ''}{p.name}</div>
            <div className="st-muted">{p.out ? t.table.out : t.table.points(p.score)}</div>
            {p.id === g.turn && g.phase === 'play' && <div className="st-timer">{left}</div>}
          </div>
        ))}
      </section>

      <section className="st-center-table">
        <button className="st-deck" disabled={!g.canDraw} onClick={() => act({ type: 'draw' })} aria-label={t.table.draw}>
          <span className="st-back" />
          <small>{t.table.deck(g.deck)}</small>
        </button>
        <div className="st-pile" aria-label={cardName(g.top)}>
          <CardFace card={g.top} />
          <div className={`st-follow ${red(g.suit) ? 'red' : ''}`} title={t.table.follow}>{SUIT_SIGN[g.suit]}</div>
        </div>
      </section>

      <p className={`st-status ${myTurn ? 'mine' : ''}`} aria-live="polite">
        {status}{myTurn && <span className="st-timer inline">{left}</span>}
      </p>

      {g.me && meP && !meP.out && (
        <section className="st-mine">
          <div className="st-hand">
            {g.hand.map((c) => {
              const ok = g.playable.includes(c);
              return (
                <button key={c} className={`st-cardbtn ${ok ? 'ok' : ''}`} disabled={!ok} onClick={() => play(c)} aria-label={cardName(c)}>
                  <CardFace card={c} />
                </button>
              );
            })}
          </div>
          <div className="st-actions st-middle">
            {g.canDraw && <button onClick={() => act({ type: 'draw' })}>{t.table.draw}</button>}
            {g.canPass && <button className="st-primary" onClick={() => act({ type: 'pass' })}>{t.table.pass}</button>}
            <span className="st-muted">{t.table.points(meP.score)} · {t.lobby.cards(g.hand.length)} ({handPoints(g.hand)})</span>
          </div>
        </section>
      )}
      {!g.me && <p className="st-note">{t.table.spectating}</p>}
      {meP?.out && g.phase !== 'over' && <p className="st-note">{t.table.youOut}</p>}

      {queen && (
        <div className="st-modal" role="dialog" aria-label={t.table.pickSuit}>
          <div className="st-card">
            <h2>{t.table.pickSuit}</h2>
            <div className="st-suits">
              {SUITS.map((s) => (
                <button key={s} className={red(s) ? 'red' : ''} aria-label={SUIT_SIGN[s]} onClick={() => act({ type: 'play', card: queen, suit: s })}>{SUIT_SIGN[s]}</button>
              ))}
            </div>
            <button className="st-ghost" onClick={() => setQueen(null)}>{t.table.cancel}</button>
          </div>
        </div>
      )}

      {(g.phase === 'pause' || g.phase === 'over') && g.last && (
        <section className="st-card st-result">
          <h2>{g.phase === 'over' ? (g.winner === g.me ? t.table.youWon : t.table.winner(name(g.winner ?? ''))) : t.table.roundWon(name(g.last.winner))}</h2>
          <table>
            <thead><tr><th /><th>{t.table.added}</th><th>{t.table.total}</th></tr></thead>
            <tbody>
              {g.players.map((p) => (
                <tr key={p.id} className={p.out ? 'out' : ''}>
                  <td>{p.name}{p.id === g.me ? ` (${t.you})` : ''}</td>
                  <td>{p.id in g.last!.added ? (g.last!.added[p.id] > 0 ? '+' : '') + g.last!.added[p.id] : '—'}</td>
                  <td>{p.out ? `${p.score} 💥` : p.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {g.phase === 'pause' ? <p className="st-muted">{t.table.nextRound} {left}</p>
            : <button className="st-primary" onClick={() => emit('sto:again')}>{t.table.again}</button>}
        </section>
      )}

      <section className="st-card st-log">
        {g.log.slice(-6).map((e) => <p key={e.n}>{logText(e, t, name)}</p>)}
      </section>

      <StoChatPanel />
    </main>
  );
}

// ------------------------------------------------------------------ chat

function StoChatPanel() {
  const t = useS();
  const { chat, emit } = useSto();
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [chat.length]);
  return (
    <section className="st-card st-chat">
      <h2>{t.chat.title}</h2>
      <div className="st-messages" ref={box}>
        {chat.length === 0 && <p className="st-muted">{t.chat.empty}</p>}
        {chat.map((c) => <p key={c.id}><b>{c.name}</b> {c.text}</p>)}
      </div>
      <form className="st-say" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        emit('sto:chat', { text });
        setText('');
      }}>
        <input value={text} maxLength={300} placeholder={t.chat.say} onChange={(e) => setText(e.target.value)} />
        <button>{t.chat.send}</button>
      </form>
    </section>
  );
}
