// Mafia's pages: /mafia (start or join), /mafia/rules, /mafia/room/CODE (lobby and game).
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DAY_CHOICES,
  EXTRAS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  NIGHT_CHOICES,
  ROLES,
  VOTE_CHOICES,
  rolesFor,
  teamOf,
  type Ability,
  type LogEntry,
  type Role,
  type Settings,
  type View,
} from '@hex/mafia';
import { api, ensureSession, getSession, setSession, signIn, type Session } from '../api';
import { navigate } from '../nav';
import { BRAND } from '../site';
import { message } from '../i18n';
import { useStore } from '../store';
import { LangSwitch } from '../components/LangSwitch';
import { useMafia, type Channel, type MafiaRoomInfo } from './store';
import { ROLE_ICON, useM, type MafiaDict } from './words';
import './mafia.css';

export const MAFIA_PATH = '/mafia';

const link = (path: string) => (e: React.MouseEvent) => {
  e.preventDefault();
  navigate(path);
};

/** Routes inside /mafia. */
export function MafiaSite({ path }: { path: string }) {
  const room = path.match(/^\/mafia\/room\/([A-Za-z0-9]{6})/);
  if (room) return <MafiaRoomPage code={room[1].toUpperCase()} />;
  if (/^\/mafia\/rules\/?$/.test(path)) return <MafiaRules />;
  return <MafiaHome />;
}

function Top({ back = '/', label = BRAND.name }: { back?: string; label?: string }) {
  return (
    <div className="mf-top">
      <a href={back} onClick={link(back)}>← {label}</a>
      <LangSwitch />
    </div>
  );
}

// ------------------------------------------------------------------ home

function MafiaHome() {
  const m = useM();
  const [session, setS] = useState<Session | null>(getSession());
  const [name, setName] = useState(session?.name ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<{ code: string; players: number; host: string }[]>([]);
  useEffect(() => {
    document.title = `${m.name} · ${BRAND.name}`;
  }, [m]);
  useEffect(() => {
    const load = () => api<typeof rooms>('/api/mafia/rooms').then(setRooms).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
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
    const r = await api<{ code: string }>('/api/mafia/rooms', { isPublic });
    navigate(`${MAFIA_PATH}/room/${r.code}`);
  }
  async function join(c: string) {
    if (!/^[A-Za-z0-9]{6}$/.test(c)) return setError(m.badCode);
    if (!(await ensure())) return;
    navigate(`${MAFIA_PATH}/room/${c.toUpperCase()}`);
  }
  const okName = name.trim().length >= 3;

  return (
    <main className="mf mf-home">
      <Top />
      <header className="mf-hero">
        <img src="/mafia/cover.svg" alt="" />
        <div>
          <h1>{m.name}</h1>
          <p className="mf-tag">{m.tagline}</p>
          <a href={`${MAFIA_PATH}/rules`} onClick={link(`${MAFIA_PATH}/rules`)}>{m.howToPlay} →</a>
        </div>
      </header>
      <section className="mf-card">
        <label className="mf-field">
          <span>{m.nickname}</span>
          <input value={name} maxLength={16} placeholder={m.nicknameHint} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="mf-actions">
          <button className="mf-primary" disabled={!okName} onClick={() => create(false)}>{m.createPrivate}</button>
          <button disabled={!okName} onClick={() => create(true)}>{m.createPublic}</button>
        </div>
        <form className="mf-code" onSubmit={(e) => (e.preventDefault(), void join(code))}>
          <label className="mf-field">
            <span>{m.roomCode}</span>
            <input value={code} maxLength={6} autoComplete="off" placeholder={m.roomCode} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </label>
          <button disabled={!okName || code.length !== 6}>{m.joinCode}</button>
        </form>
        {error && <p role="alert" className="mf-error">{error}</p>}
      </section>
      <section className="mf-card">
        <h2>{m.publicRooms}</h2>
        {rooms.length === 0 ? <p className="mf-muted">{m.noRooms}</p> : (
          <ul className="mf-list">
            {rooms.map((r) => (
              <li key={r.code}>
                <span>{m.roomOf(r.host)} · {r.players}/{MAX_PLAYERS}</span>
                <button disabled={!okName} onClick={() => join(r.code)}>{m.join}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

// ------------------------------------------------------------------ rules

function MafiaRules() {
  const m = useM();
  useEffect(() => {
    document.title = `${m.rules.title} · ${BRAND.name}`;
  }, [m]);
  return (
    <main className="mf mf-rules">
      <Top back={MAFIA_PATH} label={m.name} />
      <h1>{m.rules.title}</h1>
      <p className="mf-lead">{m.rules.intro}</p>
      {m.rules.sections.map(([h, p]) => (
        <section key={h} className="mf-card"><h2>{h}</h2><p>{p}</p></section>
      ))}
      <section className="mf-card">
        <h2>{m.rules.rolesTitle}</h2>
        <ul className="mf-roles">
          {ROLES.map((r) => (
            <li key={r} className={`team-${teamOf(r)}`}>
              <span className="mf-role-icon" aria-hidden>{ROLE_ICON[r]}</span>
              <div><b>{m.roles[r]}</b><p>{m.roleText[r]}</p></div>
            </li>
          ))}
        </ul>
      </section>
      <p><a className="mf-button" href={MAFIA_PATH} onClick={link(MAFIA_PATH)}>{m.name} →</a></p>
    </main>
  );
}

// ------------------------------------------------------------------ room

function MafiaRoomPage({ code }: { code: string }) {
  const m = useM();
  const [session, setS] = useState<Session | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const { room, game, notFound, join } = useMafia();

  useEffect(() => {
    ensureSession().then(setS);
  }, []);
  useEffect(() => {
    if (!session) return;
    join(code);
    return () => {
      const st = useMafia.getState();
      if (st.room?.status === 'lobby') st.leave();
      else st.disconnect();
    };
  }, [session, code, join]);
  useEffect(() => {
    document.title = `${m.name} ${code} · ${BRAND.name}`;
  }, [m, code]);

  const exit = () => {
    useMafia.getState().leave();
    navigate(MAFIA_PATH);
  };

  if (session === undefined) return <main className="mf mf-center" />;
  if (!session) {
    return (
      <main className="mf mf-center">
        <Top back={MAFIA_PATH} label={m.name} />
        <form className="mf-card" onSubmit={async (e) => {
          e.preventDefault();
          try {
            setS(await signIn(name.trim()));
          } catch (err) {
            setError(message((err as Error).message));
          }
        }}>
          <h2>{m.joinTitle(code)}</h2>
          <label className="mf-field">
            <span>{m.nickname}</span>
            <input autoFocus value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="mf-primary" disabled={name.trim().length < 3}>{m.join}</button>
          {error && <p className="mf-error">{error}</p>}
        </form>
      </main>
    );
  }
  if (notFound) {
    return (
      <main className="mf mf-center">
        <div className="mf-card">
          <h2>{m.notFound(code)}</h2>
          <button onClick={() => navigate(MAFIA_PATH)}>{m.backHome}</button>
        </div>
      </main>
    );
  }
  if (!room) return <main className="mf mf-center"><p className="mf-muted">{m.connecting(code)}</p></main>;
  if (room.status === 'lobby' || !game) return <MafiaLobby room={room} me={session.id} onExit={exit} />;
  return <MafiaGame room={room} game={game} me={session.id} onExit={exit} />;
}

// ------------------------------------------------------------------ lobby

function Choice<T extends string | number | boolean>({ label, value, choices, disabled, change }: {
  label: string; value: T; choices: [T, string][]; disabled: boolean; change: (v: T) => void;
}) {
  return (
    <fieldset className="mf-choice" disabled={disabled}>
      <legend>{label}</legend>
      <div>
        {choices.map(([v, text]) => (
          <button key={String(v)} aria-pressed={v === value} onClick={() => v !== value && change(v)}>{text}</button>
        ))}
      </div>
    </fieldset>
  );
}

function MafiaLobby({ room, me, onExit }: { room: MafiaRoomInfo; me: string; onExit: () => void }) {
  const m = useM();
  const emit = useMafia((s) => s.emit);
  const [copied, setCopied] = useState(false);
  const [call, setCall] = useState(room.callUrl);
  useEffect(() => setCall(room.callUrl), [room.callUrl]);
  const isHost = room.hostId === me;
  const mine = room.seats.find((s) => s.id === me);
  const n = room.seats.length;
  const s = room.settings;
  const set = (patch: Partial<Settings>) => emit('mafia:settings', { settings: { ...s, ...patch } });
  const canStart = n >= MIN_PLAYERS && n <= MAX_PLAYERS && room.seats.every((x) => x.ready);
  const deal = useMemo(() => {
    const k = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, n));
    const count = new Map<Role, number>();
    for (const r of rolesFor(k, s.extras)) count.set(r, (count.get(r) ?? 0) + 1);
    return { k, count: [...count] };
  }, [n, s.extras]);
  const secs = (ms: number) => m.lobby.min(ms / 1000);
  const url = `${location.origin}${MAFIA_PATH}/room/${room.code}`;

  return (
    <main className="mf mf-lobby">
      <div className="mf-top">
        <button className="mf-ghost" onClick={onExit}>← {m.leave}</button>
        <LangSwitch />
      </div>
      <section className="mf-card mf-roomhead">
        <div>
          <div className="mf-muted">{m.lobby.code}</div>
          <div className="mf-roomcode">{room.code}</div>
        </div>
        <button onClick={() => {
          navigator.clipboard?.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}>{copied ? m.lobby.copied : m.lobby.copyLink}</button>
      </section>

      <section className="mf-card">
        <h2>{m.lobby.players(n)}</h2>
        <ul className="mf-seats">
          {room.seats.map((x) => (
            <li key={x.id} className={x.connected ? '' : 'away'}>
              <span className="mf-avatar" aria-hidden>{x.name.slice(0, 1).toUpperCase()}</span>
              <span className="mf-seatname">
                {x.name}
                {x.id === me && <em> ({m.you})</em>}
                {x.id === room.hostId && <span className="mf-pill">{m.lobby.host}</span>}
                {!x.connected && <span className="mf-pill dim">{m.lobby.away}</span>}
              </span>
              <span className={x.ready ? 'mf-ok' : 'mf-muted'}>{x.ready ? m.lobby.ready : m.lobby.notReady}</span>
              {isHost && x.id !== me && <button className="mf-ghost small" onClick={() => emit('mafia:kick', { playerId: x.id })}>{m.lobby.kick}</button>}
            </li>
          ))}
        </ul>
        {n < MIN_PLAYERS && <p className="mf-muted">{m.lobby.need(n)}</p>}
        <div className="mf-actions">
          {mine && (
            <button className={mine.ready ? '' : 'mf-primary'} onClick={() => emit('mafia:ready', { ready: !mine.ready })}>
              {mine.ready ? m.lobby.notYet : m.lobby.imReady}
            </button>
          )}
          {isHost && <button className="mf-primary" disabled={!canStart} onClick={() => emit('mafia:start')}>{m.lobby.start}</button>}
        </div>
        {room.callUrl && <p><a className="mf-button" href={room.callUrl} target="_blank" rel="noreferrer noopener">📹 {m.lobby.callOpen}</a></p>}
      </section>

      <section className="mf-card">
        <h2>{m.lobby.roles(deal.k)}</h2>
        <ul className="mf-deal">
          {deal.count.map(([r, k]) => (
            <li key={r} className={`team-${teamOf(r)}`}>{ROLE_ICON[r]} {m.roles[r]}{k > 1 ? ` ×${k}` : ''}</li>
          ))}
        </ul>
      </section>

      <section className="mf-card mf-settings">
        <h2>{m.lobby.settings}</h2>
        <fieldset className="mf-choice" disabled={!isHost}>
          <legend>{m.lobby.extras}</legend>
          <div>
            {EXTRAS.map((e) => {
              const on = s.extras.includes(e);
              return (
                <button key={e} aria-pressed={on} onClick={() => set({ extras: on ? s.extras.filter((x) => x !== e) : [...s.extras, e] })}>
                  {ROLE_ICON[e]} {m.roles[e]}
                </button>
              );
            })}
          </div>
          <small className="mf-muted">{m.lobby.extrasHint}</small>
        </fieldset>
        <Choice label={m.lobby.day} value={s.dayMs} disabled={!isHost} change={(v) => set({ dayMs: v })} choices={DAY_CHOICES.map((v) => [v, secs(v)])} />
        <Choice label={m.lobby.night} value={s.nightMs} disabled={!isHost} change={(v) => set({ nightMs: v })} choices={NIGHT_CHOICES.map((v) => [v, secs(v)])} />
        <Choice label={m.lobby.vote} value={s.voteMs} disabled={!isHost} change={(v) => set({ voteMs: v })} choices={VOTE_CHOICES.map((v) => [v, secs(v)])} />
        <Choice label={m.lobby.reveal} value={s.revealRoles} disabled={!isHost} change={(v) => set({ revealRoles: v })} choices={[[true, m.lobby.yes], [false, m.lobby.no]]} />
        <Choice label={m.lobby.visibility} value={room.isPublic} disabled={!isHost} change={(v) => emit('mafia:settings', { isPublic: v })} choices={[[false, m.lobby.private], [true, m.lobby.public]]} />
        <Choice label={m.lobby.together} value={room.chatOn} disabled={!isHost} change={(v) => emit('mafia:settings', { chatOn: v })} choices={[[true, m.lobby.chatOn], [false, m.lobby.chatOff]]} />
        <label className="mf-field">
          <span>{m.lobby.call}</span>
          <input value={call} disabled={!isHost} maxLength={300} placeholder="https://t.me/…" inputMode="url"
            onChange={(e) => setCall(e.target.value)} onBlur={() => call !== room.callUrl && emit('mafia:settings', { callUrl: call })} />
          <small className="mf-muted">{m.lobby.callHint}</small>
        </label>
      </section>

      <MafiaChatPanel room={room} game={null} me={me} />
    </main>
  );
}

// ------------------------------------------------------------------ game

function useCountdown(endsAt: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function logText(e: LogEntry, m: MafiaDict, name: (id: string) => string): string | null {
  switch (e.k) {
    case 'night': return m.log.night(e.round);
    case 'day': return m.log.day(e.round);
    case 'died': return m.log.died(name(e.id), e.role ? m.roles[e.role] : null);
    case 'quiet': return m.log.quiet;
    case 'silenced': return m.log.silenced(name(e.id));
    case 'voteStart': return m.log.voteStart;
    case 'votedOut': return m.log.votedOut(name(e.id), e.votes, e.role ? m.roles[e.role] : null);
    case 'noVerdict': return m.log.noVerdict;
    case 'win': return e.team ? m.wins[e.team] : m.draw;
  }
}

function MafiaGame({ room, game: g, me, onExit }: { room: MafiaRoomInfo; game: View; me: string; onExit: () => void }) {
  const m = useM();
  const { act, emit } = useMafia();
  const ask = useStore((s) => s.ask);
  const clock = useCountdown(g.endsAt);
  const name = (id: string) => g.players.find((p) => p.id === id)?.name ?? '?';
  const night = g.phase === 'night';
  const tally = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of Object.values(g.votes)) if (t) c[t] = (c[t] ?? 0) + 1;
    return c;
  }, [g.votes]);
  const myVote = g.me && g.me in g.votes ? g.votes[g.me] : undefined;
  const alive = g.players.filter((p) => p.alive);
  const lastMorning = [...g.log].reverse().find((l) => l.k === 'day' || l.k === 'night');
  const news = g.log.slice(lastMorning ? lastMorning.n : 0);
  const pending = g.abilities.find((a) => !a.chosen && a.targets.length);
  const [pick, setPick] = useState<Ability | null>(null);
  const ability = g.abilities.find((a) => a.ability === (pick ?? pending?.ability)) ?? null;
  useEffect(() => setPick(null), [g.round, g.phase]);

  const leave = async () => {
    if (await ask(m.leaveAsk)) onExit();
  };

  return (
    <main className={`mf mf-game phase-${g.phase}`}>
      <header className="mf-bar">
        <button className="mf-ghost" onClick={leave}>← {m.leave}</button>
        <div className="mf-phase">
          <b>{g.phase === 'ended' ? m.phase.ended : m.phase[g.phase](g.round)}</b>
          {g.phase !== 'ended' && <span className="mf-clock">{clock}</span>}
        </div>
        <LangSwitch />
      </header>

      {g.myRole && (
        <section className={`mf-card mf-me team-${teamOf(g.myRole)}`}>
          <span className="mf-role-icon big" aria-hidden>{ROLE_ICON[g.myRole]}</span>
          <div>
            <div className="mf-muted">{m.yourRole}</div>
            <b className="mf-rolename">{m.roles[g.myRole]}</b>
            <p>{m.roleText[g.myRole]}</p>
          </div>
        </section>
      )}
      {!g.me && <p className="mf-note">{m.spectating}</p>}
      {g.me && !g.alive && !g.over && <p className="mf-note">{m.youDied}</p>}
      {room.callUrl && !g.over && <p className="mf-note"><a href={room.callUrl} target="_blank" rel="noreferrer noopener">📹 {m.lobby.callOpen}</a></p>}

      {g.over && (
        <section className="mf-card mf-result">
          <h2>{g.winner ? m.wins[g.winner] : m.draw}</h2>
          {g.me && <p className="mf-big">{g.winner && g.myRole && teamOf(g.myRole) === g.winner ? '🏆' : '🥀'}</p>}
          <button className="mf-primary" onClick={() => emit('mafia:again')}>{m.again}</button>
        </section>
      )}

      <section className="mf-card mf-news" aria-live="polite">
        {news.map((e) => {
          const text = logText(e, m, name);
          return text ? <p key={e.n}>{text}</p> : null;
        })}
        {g.phase === 'day' && <p className="mf-muted">{m.talk}</p>}
      </section>

      {/* Night: what I do. Everyone alive has something to tap, so a table can't tell roles apart. */}
      {night && g.alive && (
        <section className="mf-card mf-act">
          {g.abilities.length > 1 && (
            <div className="mf-tabs" role="tablist">
              {g.abilities.map((a) => (
                <button key={a.ability} role="tab" aria-selected={ability?.ability === a.ability} onClick={() => setPick(a.ability)}>
                  {m.ability[a.ability]}{a.chosen ? ' ✓' : ''}
                </button>
              ))}
            </div>
          )}
          {ability && (
            <>
              <h2>{m.ability[ability.ability]}</h2>
              {ability.chosen && <p className="mf-ok">{m.done[ability.ability](name(ability.chosen))}</p>}
              <div className="mf-targets">
                {ability.targets.map((id) => (
                  <button key={id} aria-pressed={ability.chosen === id}
                    onClick={() => act({ type: 'night', ability: ability.ability, target: id })}>
                    {name(id)}
                    {Object.entries(g.teamPicks).filter(([, t]) => t === id).map(([who]) => (
                      <small key={who} className="mf-teampick">🕶️ {name(who)}</small>
                    ))}
                  </button>
                ))}
              </div>
            </>
          )}
          {!pending && <p className="mf-muted">{m.waitNight}</p>}
        </section>
      )}
      {night && !g.alive && !g.over && <p className="mf-note">{m.sleeping}</p>}

      {g.phase === 'day' && g.alive && (
        <section className="mf-card mf-act">
          <button className="mf-primary" disabled={g.ready.includes(g.me!)} onClick={() => act({ type: 'ready' })}>
            {g.ready.includes(g.me!) ? '✓ ' : ''}{m.readyVote}
          </button>
          <span className="mf-muted">{m.waitingVote(g.ready.length, alive.length)}</span>
        </section>
      )}

      {g.phase === 'vote' && g.me && g.alive && (
        <section className="mf-card mf-act">
          {g.silenced.includes(g.me) ? <p className="mf-muted">{m.silencedYou}</p>
            : myVote !== undefined ? <p className="mf-ok">{m.youVoted(myVote ? name(myVote) : null)}</p>
            : (
              <div className="mf-targets">
                {alive.filter((p) => p.id !== g.me).map((p) => (
                  <button key={p.id} onClick={() => act({ type: 'vote', target: p.id })}>{m.voteFor}: {p.name}</button>
                ))}
                <button className="mf-ghost" onClick={() => act({ type: 'vote', target: null })}>{m.voteNobody}</button>
              </div>
            )}
        </section>
      )}

      <section className="mf-card">
        <ul className="mf-players">
          {g.players.map((p) => {
            const seat = room.seats.find((s) => s.id === p.id);
            const role = p.role;
            return (
              <li key={p.id} className={`${p.alive ? '' : 'dead'} ${role ? `team-${teamOf(role)}` : ''}`}>
                <span className="mf-avatar" aria-hidden>{role ? ROLE_ICON[role] : p.name.slice(0, 1).toUpperCase()}</span>
                <span className="mf-seatname">
                  {p.name}{p.id === g.me && <em> ({m.you})</em>}
                  {role && <small>{m.roles[role]}</small>}
                </span>
                {!p.alive && <span className="mf-pill dim">{m.dead}</span>}
                {seat && !seat.connected && p.alive && <span className="mf-pill dim">{m.lobby.away}</span>}
                {g.phase === 'day' && g.ready.includes(p.id) && <span className="mf-pill">✓</span>}
                {g.phase === 'vote' && tally[p.id] ? <span className="mf-pill warn">{m.votes(tally[p.id])}</span> : null}
                {g.phase === 'vote' && p.id in g.votes && <small className="mf-muted">→ {g.votes[p.id] ? name(g.votes[p.id]!) : m.voteNobody}</small>}
              </li>
            );
          })}
        </ul>
      </section>

      {g.checks.length > 0 && (
        <section className="mf-card">
          <h2>{m.notes}</h2>
          <ul className="mf-list">
            {g.checks.map((c) => (
              <li key={`${c.round}${c.ability}`}>
                <span>{m.phase.night(c.round)}</span>
                <b className={c.found ? 'mf-warn' : ''}>
                  {c.found === null ? m.blocked(name(c.target))
                    : c.ability === 'check' ? (c.found ? m.checkFound : m.checkClear)(name(c.target))
                    : (c.found ? m.donFound : m.donClear)(name(c.target))}
                </b>
              </li>
            ))}
          </ul>
        </section>
      )}

      <MafiaChatPanel room={room} game={g} me={me} />
    </main>
  );
}

// ------------------------------------------------------------------ chat

function channelsFor(room: MafiaRoomInfo, g: View | null, me: string): Channel[] {
  const seated = room.seats.some((s) => s.id === me);
  if (!g || g.over) return seated ? ['town'] : ['dead'];
  if (!g.me || !g.alive) return ['dead'];
  const out: Channel[] = [];
  if (g.phase !== 'night') out.push('town');
  if (g.myRole && teamOf(g.myRole) === 'mafia') out.push('mafia');
  return out;
}

function MafiaChatPanel({ room, game, me }: { room: MafiaRoomInfo; game: View | null; me: string }) {
  const m = useM();
  const { chat, emit } = useMafia();
  const can = channelsFor(room, game, me);
  const readable = useMemo(() => [...new Set(chat.map((c) => c.channel))], [chat]);
  const tabs = [...new Set<Channel>([...can, ...readable])];
  const [tab, setTab] = useState<Channel>(can[0] ?? 'town');
  useEffect(() => {
    if (!tabs.includes(tab)) setTab(can[0] ?? tabs[0] ?? 'town');
  }, [tabs.join(), can.join()]);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const shown = chat.filter((c) => c.channel === tab);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [shown.length, tab]);
  const chatOff = !room.chatOn && room.status === 'playing' && tab === 'town';
  const mayWrite = can.includes(tab) && !chatOff;

  return (
    <section className="mf-card mf-chat">
      <div className="mf-tabs" role="tablist" aria-label={m.chat.title}>
        {(tabs.length ? tabs : (['town'] as Channel[])).map((c) => (
          <button key={c} role="tab" aria-selected={c === tab} onClick={() => setTab(c)}>{m.chat[c]}</button>
        ))}
      </div>
      <div className="mf-messages" ref={box}>
        {shown.length === 0 && <p className="mf-muted">{m.chat.empty}</p>}
        {shown.map((c) => (
          <p key={c.id}><b>{c.name}</b> {c.text}</p>
        ))}
      </div>
      {mayWrite ? (
        <form className="mf-say" onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          emit('mafia:chat', { text, channel: tab });
          setText('');
        }}>
          <input value={text} maxLength={300} placeholder={m.chat.say} onChange={(e) => setText(e.target.value)} />
          <button>{m.chat.send}</button>
        </form>
      ) : (
        <p className="mf-muted">{chatOff ? m.chat.off : m.chat.closed}</p>
      )}
    </section>
  );
}
