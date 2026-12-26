// Bazaar's pages: /bazaar (start or join), /bazaar/rules, /bazaar/game/CODE (lobby and game).
import { useEffect, useRef, useState } from 'react';
import {
  BOARD,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROUND_CHOICES,
  TURN_CHOICES,
  rentOf,
  stallsOf,
  worth,
  type Corner,
  type Guild,
  type LogEntry,
  type Space,
  type State,
  type View,
} from '@hex/bazaar';
import { api, ensureSession, getSession, setSession, signIn, type Session } from '../api';
import { navigate } from '../nav';
import { BRAND } from '../site';
import { message } from '../i18n';
import { useStore } from '../store';
import { LangSwitch } from '../components/LangSwitch';
import { useBazaar, type BazaarRoomInfo } from './store';
import { useB } from './words';
import './bazaar.css';

export const BAZAAR_PATH = '/bazaar';

const link = (path: string) => (e: React.MouseEvent) => {
  e.preventDefault();
  navigate(path);
};

/** Routes inside /bazaar. */
export function BazaarSite({ path }: { path: string }) {
  const room = path.match(/^\/bazaar\/game\/([A-Za-z0-9]{6})/);
  if (room) return <BazaarRoomPage code={room[1].toUpperCase()} />;
  if (/^\/bazaar\/rules\/?$/.test(path)) return <BazaarRules />;
  return <BazaarHome />;
}

function Top({ back = '/', label = BRAND.name }: { back?: string; label?: string }) {
  return (
    <div className="bz-top">
      <a href={back} onClick={link(back)}>← {label}</a>
      <LangSwitch />
    </div>
  );
}

// ------------------------------------------------------------------ home

function BazaarHome() {
  const t = useB();
  const [session, setS] = useState<Session | null>(getSession());
  const [name, setName] = useState(session?.name ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<{ code: string; players: number; host: string }[]>([]);
  useEffect(() => {
    document.title = `${t.name} · ${BRAND.name}`;
  }, [t]);
  useEffect(() => {
    const load = () => api<typeof rooms>('/api/bazaar/rooms').then(setRooms).catch(() => {});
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
    const r = await api<{ code: string }>('/api/bazaar/rooms', { isPublic });
    navigate(`${BAZAAR_PATH}/game/${r.code}`);
  }
  async function join(c: string) {
    if (!/^[A-Za-z0-9]{6}$/.test(c)) return setError(t.badCode);
    if (!(await ensure())) return;
    navigate(`${BAZAAR_PATH}/game/${c.toUpperCase()}`);
  }
  const okName = name.trim().length >= 3;

  return (
    <main className="bz bz-home">
      <Top />
      <header className="bz-hero">
        <img src="/bazaar/cover.svg" alt="" />
        <div>
          <h1>{t.name}</h1>
          <p className="bz-tag">{t.tagline}</p>
          <a href={`${BAZAAR_PATH}/rules`} onClick={link(`${BAZAAR_PATH}/rules`)}>{t.howToPlay} →</a>
        </div>
      </header>
      <section className="bz-card">
        <label className="bz-field">
          <span>{t.nickname}</span>
          <input value={name} maxLength={16} placeholder={t.nicknameHint} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="bz-actions">
          <button className="bz-primary" disabled={!okName} onClick={() => create(false)}>{t.createPrivate}</button>
          <button disabled={!okName} onClick={() => create(true)}>{t.createPublic}</button>
        </div>
        <form className="bz-code" onSubmit={(e) => (e.preventDefault(), void join(code))}>
          <label className="bz-field">
            <span>{t.roomCode}</span>
            <input value={code} maxLength={6} autoComplete="off" placeholder={t.roomCode} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </label>
          <button disabled={!okName || code.length !== 6}>{t.joinCode}</button>
        </form>
        {error && <p role="alert" className="bz-error">{error}</p>}
      </section>
      <section className="bz-card">
        <h2>{t.publicRooms}</h2>
        {rooms.length === 0 ? <p className="bz-muted">{t.noRooms}</p> : (
          <ul className="bz-list">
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

function BazaarRules() {
  const t = useB();
  useEffect(() => {
    document.title = `${t.rules.title} · ${BRAND.name}`;
  }, [t]);
  return (
    <main className="bz bz-rules">
      <Top back={BAZAAR_PATH} label={t.name} />
      <h1>{t.rules.title}</h1>
      <p className="bz-lead">{t.rules.intro}</p>
      {t.rules.sections.map(([h, p]) => (
        <section key={h} className="bz-card"><h2>{h}</h2><p>{p}</p></section>
      ))}
      <p><a className="bz-button" href={BAZAAR_PATH} onClick={link(BAZAAR_PATH)}>{t.name} →</a></p>
    </main>
  );
}

// ------------------------------------------------------------------ table page

function BazaarRoomPage({ code }: { code: string }) {
  const t = useB();
  const [session, setS] = useState<Session | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const { room, game, notFound, join } = useBazaar();

  useEffect(() => {
    ensureSession().then(setS);
  }, []);
  useEffect(() => {
    if (!session) return;
    join(code);
    return () => {
      const st = useBazaar.getState();
      if (st.room?.status === 'lobby') st.leave();
      else st.disconnect();
    };
  }, [session, code, join]);
  useEffect(() => {
    document.title = `${t.name} ${code} · ${BRAND.name}`;
  }, [t, code]);

  const exit = () => {
    useBazaar.getState().leave();
    navigate(BAZAAR_PATH);
  };

  if (session === undefined) return <main className="bz bz-center" />;
  if (!session) {
    return (
      <main className="bz bz-center">
        <Top back={BAZAAR_PATH} label={t.name} />
        <form className="bz-card" onSubmit={async (e) => {
          e.preventDefault();
          try {
            setS(await signIn(name.trim()));
          } catch (err) {
            setError(message((err as Error).message));
          }
        }}>
          <h2>{t.joinTitle(code)}</h2>
          <label className="bz-field">
            <span>{t.nickname}</span>
            <input autoFocus value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="bz-primary" disabled={name.trim().length < 3}>{t.join}</button>
          {error && <p className="bz-error">{error}</p>}
        </form>
      </main>
    );
  }
  if (notFound) {
    return (
      <main className="bz bz-center">
        <div className="bz-card">
          <h2>{t.notFound(code)}</h2>
          <button onClick={() => navigate(BAZAAR_PATH)}>{t.backHome}</button>
        </div>
      </main>
    );
  }
  if (!room) return <main className="bz bz-center"><p className="bz-muted">{t.connecting(code)}</p></main>;
  if (room.status === 'lobby' || !game) return <BazaarLobby room={room} me={session.id} onExit={exit} />;
  return <BazaarGame room={room} game={game} me={session.id} onExit={exit} />;
}

// ------------------------------------------------------------------ lobby

function Choice<T extends string | number | boolean>({ label, value, choices, disabled, change }: {
  label: string; value: T; choices: [T, string][]; disabled: boolean; change: (v: T) => void;
}) {
  return (
    <fieldset className="bz-choice" disabled={disabled}>
      <legend>{label}</legend>
      <div>
        {choices.map(([v, text]) => (
          <button key={String(v)} aria-pressed={v === value} onClick={() => v !== value && change(v)}>{text}</button>
        ))}
      </div>
    </fieldset>
  );
}

function BazaarLobby({ room, me, onExit }: { room: BazaarRoomInfo; me: string; onExit: () => void }) {
  const t = useB();
  const emit = useBazaar((s) => s.emit);
  const [copied, setCopied] = useState(false);
  const isHost = room.hostId === me;
  const mine = room.seats.find((s) => s.id === me);
  const n = room.seats.length;
  const s = room.settings;
  const set = (patch: Partial<typeof s>) => emit('bz:settings', { settings: { ...s, ...patch } });
  const canStart = n >= MIN_PLAYERS && n <= MAX_PLAYERS && room.seats.every((x) => x.ready);
  const url = `${location.origin}${BAZAAR_PATH}/game/${room.code}`;

  return (
    <main className="bz bz-lobby">
      <div className="bz-top">
        <button className="bz-ghost" onClick={onExit}>← {t.leave}</button>
        <LangSwitch />
      </div>
      <section className="bz-card bz-roomhead">
        <div>
          <div className="bz-muted">{t.lobby.code}</div>
          <div className="bz-roomcode">{room.code}</div>
        </div>
        <button onClick={() => {
          navigator.clipboard?.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}>{copied ? t.lobby.copied : t.lobby.copyLink}</button>
      </section>

      <section className="bz-card">
        <h2>{t.lobby.players(n)}</h2>
        <ul className="bz-seats">
          {room.seats.map((x) => (
            <li key={x.id} className={x.connected ? '' : 'away'}>
              <span className="bz-avatar" aria-hidden>{x.bot ? '🤖' : x.name.slice(0, 1).toUpperCase()}</span>
              <span className="bz-seatname">
                {x.name}
                {x.id === me && <em> ({t.you})</em>}
                {x.id === room.hostId && <span className="bz-pill">{t.lobby.host}</span>}
                {x.bot && <span className="bz-pill dim">{t.lobby.bot}</span>}
                {!x.connected && <span className="bz-pill dim">{t.lobby.away}</span>}
              </span>
              <span className={x.ready ? 'bz-ok' : 'bz-muted'}>{x.ready ? t.lobby.ready : t.lobby.notReady}</span>
              {isHost && x.id !== me && <button className="bz-ghost small" onClick={() => emit('bz:kick', { playerId: x.id })}>{t.lobby.remove}</button>}
            </li>
          ))}
        </ul>
        {n < MIN_PLAYERS && <p className="bz-muted">{t.lobby.need}</p>}
        <div className="bz-actions">
          {isHost && n < MAX_PLAYERS && <button onClick={() => emit('bz:addBot')}>🤖 {t.lobby.addBot}</button>}
          {mine && (
            <button className={mine.ready ? '' : 'bz-primary'} onClick={() => emit('bz:ready', { ready: !mine.ready })}>
              {mine.ready ? t.lobby.notYet : t.lobby.imReady}
            </button>
          )}
          {isHost && <button className="bz-primary" disabled={!canStart} onClick={() => emit('bz:start')}>{t.lobby.start}</button>}
        </div>
      </section>

      <section className="bz-card">
        <h2>{t.lobby.settings}</h2>
        <Choice label={t.lobby.rounds} value={s.rounds} disabled={!isHost} change={(v) => set({ rounds: v })} choices={ROUND_CHOICES.map((v) => [v, t.lobby.roundsN(v)])} />
        <Choice label={t.lobby.turn} value={s.turnMs} disabled={!isHost} change={(v) => set({ turnMs: v })} choices={TURN_CHOICES.map((v) => [v, t.lobby.secs(v / 1000)])} />
        <Choice label={t.lobby.visibility} value={room.isPublic} disabled={!isHost} change={(v) => emit('bz:settings', { isPublic: v })} choices={[[false, t.lobby.private], [true, t.lobby.public]]} />
      </section>

      <BazaarChatPanel />
    </main>
  );
}

// ------------------------------------------------------------------ the game

const COLORS = ['#e4572e', '#29a3d6', '#f2c14e', '#6cc551', '#b15de0', '#f28ab2'];
const GUILD_ICON: Record<Guild, string> = { spices: '🌶️', bread: '🫓', pottery: '🏺', copper: '🫖', silk: '🧵', carpets: '🧶', jewels: '💎', gold: '👑' };
const GUILD_COLOR: Record<Guild, string> = {
  spices: '#c0392b', bread: '#d68a2e', pottery: '#a0522d', copper: '#c27c4e',
  silk: '#8e44ad', carpets: '#2e86c1', jewels: '#17a589', gold: '#d4ac0d',
};
const CORNER_ICON: Record<Corner, string> = { start: '🐫', teahouse: '🍵', oasis: '🌴', customs: '🛂' };
const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

/** Where space i sits on a 7×7 grid, clockwise from the top-left corner. */
function cell(i: number): { gridRow: number; gridColumn: number } {
  if (i <= 6) return { gridRow: 1, gridColumn: 1 + i };
  if (i <= 12) return { gridRow: 1 + (i - 6), gridColumn: 7 };
  if (i <= 18) return { gridRow: 7, gridColumn: 7 - (i - 12) };
  return { gridRow: 7 - (i - 18), gridColumn: 1 };
}

function useCountdown(endsAt: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

type T = ReturnType<typeof useB>;

function spaceName(i: number, t: T) {
  const sp = BOARD[i];
  if (sp.kind === 'stall') return t.stalls[sp.guild][sp.second ? 1 : 0];
  if (sp.kind === 'fortune') return t.fortuneSpace;
  return t.corners[sp.corner];
}

function logText(e: LogEntry, t: T, name: (id: string) => string): string {
  switch (e.k) {
    case 'roll': return t.log.roll(name(e.id), e.dice[0], e.dice[1]);
    case 'lap': return t.log.lap(name(e.id));
    case 'buy': return t.log.buy(name(e.id), spaceName(e.space, t), e.price);
    case 'rent': return t.log.rent(name(e.id), name(e.to), e.amount);
    case 'build': return t.log.build(name(e.id), spaceName(e.space, t), t.game.level(e.level));
    case 'fortune': return t.log.fortune(name(e.id), t.fortunes[e.card]);
    case 'customs': return t.log.customs(name(e.id));
    case 'well': return t.log.well(name(e.id), e.amount);
    case 'sold': return t.log.sold(name(e.id), e.amount);
    case 'broke': return t.log.broke(name(e.id));
    case 'skip': return t.log.skip(name(e.id));
    case 'offer': return t.log.offer(name(e.id), name(e.to));
    case 'traded': return t.log.traded(name(e.id), name(e.to));
    case 'declined': return t.log.declined(name(e.id));
    case 'round': return t.log.round(e.round);
    case 'win': return t.log.win(name(e.id), e.worth);
  }
}

/** Stalls a player could put into a trade: theirs, in a guild with no buildings. */
function tradable(g: View, id: string) {
  return BOARD.flatMap((sp, i) =>
    sp.kind === 'stall' && g.owner[i] === id && stallsOf(sp.guild).every((j) => g.level[j] === 0) ? [i] : [],
  );
}

function BazaarGame({ room, game: g, me, onExit }: { room: BazaarRoomInfo; game: View; me: string; onExit: () => void }) {
  const t = useB();
  const { act, emit } = useBazaar();
  const ask = useStore((s) => s.ask);
  const left = useCountdown(g.endsAt);
  const [picked, setPicked] = useState<number | null>(null);
  const [trading, setTrading] = useState(false);
  void room;
  void me;
  const name = (id: string) => g.players.find((p) => p.id === id)?.name ?? '?';
  const colorOf = (id: string | null) => (id ? COLORS[g.players.findIndex((p) => p.id === id) % COLORS.length] : 'transparent');
  const cur = g.players[g.turn];
  const meP = g.players.find((p) => p.id === g.me);
  const myTurn = !!meP && cur.id === meP.id && g.phase !== 'over';
  const here = BOARD[cur.pos];
  const offerForMe = g.trade && g.trade.to === g.me ? g.trade : null;
  const over = g.phase === 'over';

  const leave = async () => {
    if (over || !meP || meP.out || (await ask(t.leaveAsk))) onExit();
  };

  const info = picked ?? cur.pos;
  const infoSpace = BOARD[info];

  return (
    <main className="bz bz-game">
      <header className="bz-bar">
        <button className="bz-ghost" onClick={leave}>← {t.leave}</button>
        <b>{t.game.round(g.round, g.settings.rounds)}</b>
        <LangSwitch />
      </header>

      <section className="bz-board" aria-label={t.name}>
        {BOARD.map((sp, i) => {
          const owner = g.owner[i];
          const tokens = g.players.filter((p) => !p.out && p.pos === i);
          return (
            <button
              key={i}
              className={`bz-space ${sp.kind} ${picked === i ? 'picked' : ''}`}
              style={{ ...cell(i), ...(owner ? { boxShadow: `inset 0 0 0 3px ${colorOf(owner)}` } : {}) }}
              onClick={() => setPicked(picked === i ? null : i)}
              aria-label={spaceName(i, t)}
            >
              {sp.kind === 'stall' && <span className="bz-band" style={{ background: GUILD_COLOR[sp.guild] }} />}
              <span className="bz-icon" aria-hidden>{sp.kind === 'stall' ? GUILD_ICON[sp.guild] : sp.kind === 'fortune' ? '✨' : CORNER_ICON[sp.corner]}</span>
              <span className="bz-label">{sp.kind === 'stall' ? (g.level[i] ? '★'.repeat(g.level[i]) : sp.price) : spaceName(i, t)}</span>
              {tokens.length > 0 && (
                <span className="bz-tokens">
                  {tokens.map((p) => <span key={p.id} className="bz-token" style={{ background: colorOf(p.id) }} title={p.name} />)}
                </span>
              )}
            </button>
          );
        })}

        <div className="bz-middle">
          <div className="bz-dice" aria-label={g.dice ? `${g.dice[0]} + ${g.dice[1]}` : ''}>
            {g.dice ? <>{DIE[g.dice[0]]}{DIE[g.dice[1]]}</> : '🎲'}
          </div>
          <p className={`bz-status ${myTurn ? 'mine' : ''}`}>
            {over ? (g.winner === g.me ? t.game.youWon : t.game.winner(name(g.winner ?? ''))) : myTurn ? t.game.yourTurn : t.game.theirTurn(cur.name)}
            {!over && <span className="bz-timer">{left}</span>}
          </p>
          {g.card && <p className="bz-fortune">✨ {t.fortunes[g.card]}</p>}
          {myTurn && (
            <div className="bz-acts">
              {g.phase === 'roll' && <button className="bz-primary" onClick={() => act({ type: 'roll' })}>{t.game.roll}</button>}
              {g.phase === 'buy' && here.kind === 'stall' && (
                <>
                  <button className="bz-primary" onClick={() => act({ type: 'buy' })}>{t.game.buy(spaceName(cur.pos, t), here.price)}</button>
                  <button onClick={() => act({ type: 'skip' })}>{t.game.skip}</button>
                </>
              )}
              {g.phase === 'end' && <button className="bz-primary" onClick={() => act({ type: 'end' })}>{t.game.end}</button>}
            </div>
          )}
          <p className="bz-muted small">{t.game.well(g.well)}</p>
        </div>
      </section>

      {offerForMe && (
        <section className="bz-card bz-offer">
          <h2>{t.game.offerFrom(name(offerForMe.from))}</h2>
          <TradeSide label={t.game.gives(name(offerForMe.from))} side={offerForMe.give} t={t} />
          <TradeSide label={t.game.youGive} side={offerForMe.get} t={t} />
          <div className="bz-actions">
            <button className="bz-primary" onClick={() => act({ type: 'accept' })}>{t.game.accept}</button>
            <button onClick={() => act({ type: 'decline' })}>{t.game.decline}</button>
          </div>
        </section>
      )}
      {g.trade && g.trade.from === g.me && <p className="bz-note">{t.game.offerTo(name(g.trade.to))}</p>}

      {myTurn && g.phase !== 'buy' && (g.buildable.length > 0 || !g.trade) && (
        <section className="bz-card">
          {g.buildable.length > 0 && (
            <>
              <h2>{t.game.build}</h2>
              <div className="bz-builds">
                {g.buildable.map((i) => {
                  const sp = BOARD[i] as Extract<Space, { kind: 'stall' }>;
                  return (
                    <button key={i} onClick={() => act({ type: 'build', space: i })}>
                      {GUILD_ICON[sp.guild]} {spaceName(i, t)}: {t.game.level(g.level[i] + 1)} · {sp.build} 🪙
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {!g.trade && !trading && <button className="bz-wide" onClick={() => setTrading(true)}>🤝 {t.game.trade}</button>}
          {!g.trade && trading && <TradeForm g={g} t={t} onDone={() => setTrading(false)} />}
        </section>
      )}

      <section className="bz-card bz-info">
        <h2>
          {infoSpace.kind === 'stall' && <span className="bz-chip" style={{ background: GUILD_COLOR[infoSpace.guild] }}>{t.guilds[infoSpace.guild]}</span>}
          {spaceName(info, t)}
        </h2>
        {infoSpace.kind === 'stall' ? (
          <dl>
            <dt>{t.game.owner}</dt><dd>{g.owner[info] ? <><span className="bz-token" style={{ background: colorOf(g.owner[info]) }} /> {name(g.owner[info]!)}</> : t.game.free}</dd>
            <dt>{t.game.price}</dt><dd>{infoSpace.price} 🪙</dd>
            <dt>{t.game.rent}</dt><dd>{g.owner[info] ? rentOfView(g, info) : infoSpace.rent} 🪙{g.level[info] ? ` · ${t.game.level(g.level[info])}` : ''}</dd>
            <dt>{t.game.buildCost}</dt><dd>{infoSpace.build} 🪙</dd>
          </dl>
        ) : infoSpace.kind === 'corner' ? <p>{t.cornerText[infoSpace.corner]}</p> : <p className="bz-muted">✨</p>}
        {picked === null && <p className="bz-muted small">{t.game.tapSpace}</p>}
      </section>

      <section className="bz-card">
        <table className="bz-players">
          <thead><tr><th /><th>{t.game.cash}</th><th>{t.game.worth}</th></tr></thead>
          <tbody>
            {g.players.map((p) => (
              <tr key={p.id} className={`${p.out ? 'out' : ''} ${p.id === cur.id && !over ? 'turn' : ''}`}>
                <td><span className="bz-token" style={{ background: colorOf(p.id) }} /> {p.bot ? '🤖 ' : ''}{p.name}{p.id === g.me ? ` (${t.you})` : ''}{p.skip ? ` · 🌪 ${t.game.missTurn}` : ''}</td>
                <td>{p.out ? '💥' : p.cash}</td>
                <td>{p.out ? '—' : worthOfView(g, p.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {over && <button className="bz-primary bz-wide" onClick={() => emit('bz:again')}>{t.game.again}</button>}
      </section>
      {!g.me && <p className="bz-note">{t.game.spectating}</p>}
      {meP?.out && !over && <p className="bz-note">{t.game.youBroke}</p>}

      <section className="bz-card bz-log">
        {g.log.slice(-8).map((e) => <p key={e.n}>{logText(e, t, name)}</p>)}
      </section>

      <BazaarChatPanel />
    </main>
  );
}

function rentOfView(g: View, i: number) {
  return rentOf(g as unknown as State, i);
}
function worthOfView(g: View, id: string) {
  return worth(g as unknown as State, id);
}

function TradeSide({ label, side, t }: { label: string; side: { cash: number; stalls: number[] }; t: T }) {
  const parts = [...side.stalls.map((i) => spaceName(i, t)), ...(side.cash ? [`${side.cash} 🪙`] : [])];
  return <p><b>{label}:</b> {parts.length ? parts.join(', ') : t.game.nothing}</p>;
}

function TradeForm({ g, t, onDone }: { g: View; t: T; onDone: () => void }) {
  const { act } = useBazaar();
  const others = g.players.filter((p) => !p.out && p.id !== g.me);
  const [to, setTo] = useState(others[0]?.id ?? '');
  const [give, setGive] = useState<number[]>([]);
  const [get, setGet] = useState<number[]>([]);
  const [giveCash, setGiveCash] = useState(0);
  const [getCash, setGetCash] = useState(0);
  const toggle = (list: number[], set: (v: number[]) => void, i: number) => set(list.includes(i) ? list.filter((x) => x !== i) : [...list, i]);
  const mine = tradable(g, g.me!);
  const theirs = tradable(g, to);
  const empty = !give.length && !get.length && !giveCash && !getCash;
  return (
    <div className="bz-trade">
      <label className="bz-field">
        <span>{t.game.tradeWith}</span>
        <select value={to} onChange={(e) => (setTo(e.target.value), setGet([]))}>
          {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <div className="bz-sides">
        <fieldset>
          <legend>{t.game.youGive}</legend>
          {mine.map((i) => (
            <label key={i}><input type="checkbox" checked={give.includes(i)} onChange={() => toggle(give, setGive, i)} /> {spaceName(i, t)}</label>
          ))}
          <label>🪙 <input type="number" min={0} step={10} value={giveCash} onChange={(e) => setGiveCash(Math.max(0, Number(e.target.value) || 0))} /></label>
        </fieldset>
        <fieldset>
          <legend>{t.game.youGet}</legend>
          {theirs.map((i) => (
            <label key={i}><input type="checkbox" checked={get.includes(i)} onChange={() => toggle(get, setGet, i)} /> {spaceName(i, t)}</label>
          ))}
          <label>🪙 <input type="number" min={0} step={10} value={getCash} onChange={(e) => setGetCash(Math.max(0, Number(e.target.value) || 0))} /></label>
        </fieldset>
      </div>
      <div className="bz-actions">
        <button className="bz-primary" disabled={empty || !to} onClick={() => {
          act({ type: 'offer', offer: { to, give: { cash: giveCash, stalls: give }, get: { cash: getCash, stalls: get } } });
          onDone();
        }}>{t.game.send}</button>
        <button onClick={onDone}>{t.game.cancel}</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ chat

function BazaarChatPanel() {
  const t = useB();
  const { chat, emit } = useBazaar();
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [chat.length]);
  return (
    <section className="bz-card bz-chat">
      <h2>{t.chat.title}</h2>
      <div className="bz-messages" ref={box}>
        {chat.length === 0 && <p className="bz-muted">{t.chat.empty}</p>}
        {chat.map((c) => <p key={c.id}><b>{c.name}</b> {c.text}</p>)}
      </div>
      <form className="bz-say" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        emit('bz:chat', { text });
        setText('');
      }}>
        <input value={text} maxLength={300} placeholder={t.chat.say} onChange={(e) => setText(e.target.value)} />
        <button>{t.chat.send}</button>
      </form>
    </section>
  );
}
