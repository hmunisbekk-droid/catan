/**
 * Mafia: the classic party game, with the server as the narrator.
 *
 * The town sleeps; the Mafia picks a victim, the Sheriff checks a suspect, the Doctor saves
 * someone. By day everyone talks and votes one player out. The town wins when every killer
 * is gone; the Mafia wins once it is as many as everyone else; the Maniac wins alone.
 *
 * Pure functions on plain data: the server keeps the state, calls `act` for each move and
 * `advance` every second, and sends each person `viewFor` their own eyes.
 */

export type Role = 'civilian' | 'mafia' | 'don' | 'sheriff' | 'doctor' | 'maniac' | 'lover' | 'bodyguard';
export type Team = 'town' | 'mafia' | 'maniac';
export type Extra = 'maniac' | 'lover' | 'bodyguard';
export type Phase = 'night' | 'day' | 'vote' | 'ended';
/** What a role can do at night. Civilians "suspect" someone: it does nothing, but at a table
 *  everyone taps their phone at night, so nobody gives their role away by sitting still. */
export type Ability = 'kill' | 'check' | 'donCheck' | 'heal' | 'visit' | 'guard' | 'suspect';

export const ROLES: Role[] = ['civilian', 'mafia', 'don', 'sheriff', 'doctor', 'maniac', 'lover', 'bodyguard'];
export const EXTRAS: Extra[] = ['maniac', 'lover', 'bodyguard'];
export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 12;
/** After this many days the game ends without a winner (a table that stopped playing). */
export const MAX_ROUNDS = 20;

export const teamOf = (role: Role): Team => (role === 'mafia' || role === 'don' ? 'mafia' : role === 'maniac' ? 'maniac' : 'town');

export const ABILITIES: Record<Role, Ability[]> = {
  civilian: ['suspect'],
  mafia: ['kill'],
  don: ['kill', 'donCheck'],
  sheriff: ['check'],
  doctor: ['heal'],
  maniac: ['kill'],
  lover: ['visit'],
  bodyguard: ['guard'],
};

export interface Settings {
  extras: Extra[];
  /** Day talk, night and vote lengths. */
  dayMs: number;
  nightMs: number;
  voteMs: number;
  /** Show a player's role when they die. */
  revealRoles: boolean;
}

export const DEFAULT_SETTINGS: Settings = { extras: [], dayMs: 120_000, nightMs: 45_000, voteMs: 30_000, revealRoles: true };
export const DAY_CHOICES = [60_000, 120_000, 180_000, 300_000];
export const NIGHT_CHOICES = [30_000, 45_000, 60_000, 90_000];
export const VOTE_CHOICES = [20_000, 30_000, 45_000, 60_000];

/** Only known values get through; anything else keeps what was there. */
export function cleanSettings(input: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const s = (input ?? {}) as Partial<Settings>;
  const pick = (v: unknown, choices: number[], d: number) => (choices.includes(v as number) ? (v as number) : d);
  return {
    extras: Array.isArray(s.extras) ? EXTRAS.filter((e) => s.extras!.includes(e)) : base.extras,
    dayMs: pick(s.dayMs, DAY_CHOICES, base.dayMs),
    nightMs: pick(s.nightMs, NIGHT_CHOICES, base.nightMs),
    voteMs: pick(s.voteMs, VOTE_CHOICES, base.voteMs),
    revealRoles: typeof s.revealRoles === 'boolean' ? s.revealRoles : base.revealRoles,
  };
}

/** Killers in the Mafia team (the Don is one of them) for a table of n. */
export const mafiaCount = (n: number) => (n >= 12 ? 4 : n >= 9 ? 3 : 2);

/** The roles dealt for n players. Extras need room: at least two civilians always remain. */
export function rolesFor(n: number, extras: Extra[]): Role[] {
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new Error(`Mafia needs ${MIN_PLAYERS}–${MAX_PLAYERS} players`);
  const roles: Role[] = ['don', ...Array<Role>(mafiaCount(n) - 1).fill('mafia'), 'sheriff', 'doctor'];
  for (const e of EXTRAS) if (extras.includes(e) && n - roles.length - 1 >= 2) roles.push(e);
  while (roles.length < n) roles.push('civilian');
  return roles;
}

export interface Player {
  id: string;
  name: string;
  role: Role;
  alive: boolean;
}

/** Something everyone sees in the story of the game. */
export type LogEntry =
  | { n: number; k: 'night'; round: number }
  | { n: number; k: 'day'; round: number }
  | { n: number; k: 'died'; id: string; role?: Role }
  | { n: number; k: 'quiet' }
  | { n: number; k: 'silenced'; id: string }
  | { n: number; k: 'voteStart' }
  | { n: number; k: 'votedOut'; id: string; votes: number; role?: Role }
  | { n: number; k: 'noVerdict' }
  | { n: number; k: 'win'; team: Team | null };

/** What a check found, seen only by the one who asked. */
export interface CheckResult {
  round: number;
  ability: 'check' | 'donCheck';
  target: string;
  /** check: the target is in the Mafia; donCheck: the target is the Sheriff. null: blocked. */
  found: boolean | null;
}

export interface State {
  version: number;
  round: number;
  phase: Phase;
  endsAt: number;
  settings: Settings;
  players: Player[];
  /** Tonight's choices: player -> ability -> target. */
  night: Record<string, Partial<Record<Ability, string>>>;
  /** Last night's heal and visit, which can't be repeated on the same person. */
  lastHeal: Record<string, string>;
  lastVisit: Record<string, string>;
  /** Visited by the Lover last night: may not vote today. */
  silenced: string[];
  /** Ready to stop talking and vote. */
  ready: string[];
  votes: Record<string, string | null>;
  checks: Record<string, CheckResult[]>;
  winner: Team | null;
  /** True once the game has ended, also without a winner. */
  over: boolean;
  log: LogEntry[];
}

export type Move =
  | { type: 'night'; ability: Ability; target: string }
  | { type: 'ready' }
  | { type: 'vote'; target: string | null };

export class MafiaError extends Error {}
const fail = (msg: string): never => {
  throw new MafiaError(msg);
};

type Rng = () => number;

function shuffle<T>(items: T[], rng: Rng) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

type Entry = LogEntry extends infer E ? (E extends LogEntry ? Omit<E, 'n'> : never) : never;
const say = (s: State, e: Entry) => s.log.push({ n: s.log.length, ...e } as LogEntry);
const clone = (s: State): State => structuredClone(s);
const find = (s: State, id: string) => s.players.find((p) => p.id === id);
const living = (s: State) => s.players.filter((p) => p.alive);

export function createGame(seats: { id: string; name: string }[], settings: Settings, now: number, rng: Rng = Math.random): State {
  const roles = shuffle(rolesFor(seats.length, settings.extras), rng);
  const s: State = {
    version: 1,
    round: 1,
    phase: 'night',
    endsAt: now + settings.nightMs,
    settings,
    players: seats.map((p, i) => ({ id: p.id, name: p.name, role: roles[i], alive: true })),
    night: {},
    lastHeal: {},
    lastVisit: {},
    silenced: [],
    ready: [],
    votes: {},
    checks: {},
    winner: null,
    over: false,
    log: [],
  };
  say(s, { k: 'night', round: 1 });
  return s;
}

/** Who may be chosen for an ability tonight. */
export function targetsFor(s: State, pid: string, ability: Ability): string[] {
  const me = find(s, pid);
  if (!me?.alive || s.phase !== 'night' || !ABILITIES[me.role].includes(ability)) return [];
  const others = living(s).filter((p) => p.id !== pid);
  switch (ability) {
    case 'kill':
      // The Mafia never shoots its own; the Maniac may shoot anyone else.
      return (me.role === 'maniac' ? others : others.filter((p) => teamOf(p.role) !== 'mafia')).map((p) => p.id);
    case 'heal':
      return living(s).filter((p) => p.id !== s.lastHeal[pid]).map((p) => p.id);
    case 'visit':
      return others.filter((p) => p.id !== s.lastVisit[pid]).map((p) => p.id);
    case 'donCheck':
      return others.filter((p) => teamOf(p.role) !== 'mafia').map((p) => p.id);
    default:
      return others.map((p) => p.id);
  }
}

/** Who may vote today: alive and not visited by the Lover. */
export const voters = (s: State) => living(s).filter((p) => !s.silenced.includes(p.id)).map((p) => p.id);

/** Has this player done everything tonight? */
const doneTonight = (s: State, p: Player) =>
  ABILITIES[p.role].every((a) => s.night[p.id]?.[a] !== undefined || targetsFor(s, p.id, a).length === 0);

export function act(state: State, pid: string, move: Move, now: number, rng: Rng = Math.random): State {
  if (state.over) fail('The game is over');
  const me = find(state, pid) ?? fail('You are not in this game');
  if (!me.alive) fail('You are out of the game');
  const s = clone(state);
  if (move.type === 'night') {
    if (s.phase !== 'night') fail('It is not night');
    if (!targetsFor(s, pid, move.ability).includes(move.target)) fail('You cannot choose that player');
    (s.night[pid] ??= {})[move.ability] = move.target;
    s.version++;
    if (living(s).every((p) => doneTonight(s, p))) return dawn(s, now, rng);
    return s;
  }
  if (move.type === 'ready') {
    if (s.phase !== 'day') fail('It is not day');
    if (!s.ready.includes(pid)) s.ready.push(pid);
    s.version++;
    if (living(s).every((p) => s.ready.includes(p.id))) return startVote(s, now);
    return s;
  }
  if (s.phase !== 'vote') fail('It is not time to vote');
  if (!voters(s).includes(pid)) fail('You cannot vote today');
  if (move.target !== null && (move.target === pid || !find(s, move.target)?.alive)) fail('You cannot vote for that player');
  s.votes[pid] = move.target;
  s.version++;
  if (voters(s).every((id) => id in s.votes)) return verdict(s, now);
  return s;
}

/** Called every second: ends a phase whose time ran out. */
export function advance(state: State, now: number, rng: Rng = Math.random): State | null {
  if (state.over || now < state.endsAt) return null;
  const s = clone(state);
  if (s.phase === 'night') return dawn(s, now, rng);
  if (s.phase === 'day') return startVote(s, now);
  return verdict(s, now);
}

function reveal(s: State, p: Player) {
  return s.settings.revealRoles ? p.role : undefined;
}

/** The Mafia's victim: the Don's choice while the Don can choose, else the most votes. */
function mafiaVictim(s: State, blocked: Set<string>, rng: Rng): string | null {
  const shooters = living(s).filter((p) => teamOf(p.role) === 'mafia' && !blocked.has(p.id));
  const don = shooters.find((p) => p.role === 'don' && s.night[p.id]?.kill);
  if (don) return s.night[don.id]!.kill!;
  const count = new Map<string, number>();
  for (const p of shooters) {
    const t = s.night[p.id]?.kill;
    if (t) count.set(t, (count.get(t) ?? 0) + 1);
  }
  if (!count.size) return null;
  const top = Math.max(...count.values());
  const tied = [...count].filter(([, n]) => n === top).map(([t]) => t);
  return tied[Math.floor(rng() * tied.length)];
}

function dawn(s: State, now: number, rng: Rng): State {
  const choice = (p: Player | undefined, a: Ability) => (p ? s.night[p.id]?.[a] : undefined);
  const holder = (role: Role) => living(s).find((p) => p.role === role);
  // The Lover's visit comes first: the visited player does nothing tonight.
  const lover = holder('lover');
  const visited = choice(lover, 'visit');
  const blocked = new Set(visited ? [visited] : []);
  const active = (p: Player | undefined) => (p && !blocked.has(p.id) ? p : undefined);

  const doctor = active(holder('doctor'));
  const healed = choice(doctor, 'heal');
  const guard = active(holder('bodyguard'));
  const guarded = choice(guard, 'guard');

  // Checks are answered at once, privately.
  for (const p of living(s)) {
    for (const a of ['check', 'donCheck'] as const) {
      const t = s.night[p.id]?.[a];
      if (!t) continue;
      const target = find(s, t)!;
      const found = blocked.has(p.id) ? null : a === 'check' ? teamOf(target.role) === 'mafia' : target.role === 'sheriff';
      (s.checks[p.id] ??= []).push({ round: s.round, ability: a, target: t, found });
    }
  }

  const shots = [mafiaVictim(s, blocked, rng), choice(active(holder('maniac')), 'kill')].filter((t): t is string => !!t);
  const dead = new Set<string>();
  for (const t of shots) {
    if (t === healed) continue;
    // The Bodyguard steps in front of the shot, and is saved only by the Doctor.
    if (guard && t === guarded && guard.id !== t) {
      if (guard.id !== healed) dead.add(guard.id);
      continue;
    }
    dead.add(t);
  }

  s.lastHeal = doctor && healed ? { [doctor.id]: healed } : {};
  s.lastVisit = lover && visited ? { [lover.id]: visited } : {};
  s.night = {};
  say(s, { k: 'day', round: s.round });
  if (!dead.size) say(s, { k: 'quiet' });
  for (const p of s.players.filter((p) => dead.has(p.id))) {
    p.alive = false;
    say(s, { k: 'died', id: p.id, role: reveal(s, p) });
  }
  s.silenced = visited && find(s, visited)?.alive ? [visited] : [];
  for (const id of s.silenced) say(s, { k: 'silenced', id });
  s.ready = [];
  s.votes = {};
  s.phase = 'day';
  s.endsAt = now + s.settings.dayMs;
  s.version++;
  return settle(s, now);
}

function startVote(s: State, now: number): State {
  s.phase = 'vote';
  s.endsAt = now + s.settings.voteMs;
  s.votes = {};
  s.version++;
  say(s, { k: 'voteStart' });
  return s;
}

/** Most votes goes out, if it beats both every other player and "nobody". A tie: nobody. */
function verdict(s: State, now: number): State {
  const count = new Map<string | null, number>();
  for (const id of voters(s)) {
    const t = s.votes[id];
    if (t !== undefined) count.set(t, (count.get(t) ?? 0) + 1);
  }
  const top = Math.max(0, ...count.values());
  const leaders = [...count].filter(([, n]) => n === top).map(([t]) => t);
  const out = top > 0 && leaders.length === 1 ? leaders[0] : null;
  if (out) {
    const p = find(s, out)!;
    p.alive = false;
    say(s, { k: 'votedOut', id: p.id, votes: top, role: reveal(s, p) });
  } else say(s, { k: 'noVerdict' });
  s.silenced = [];
  s.version++;
  const ended = settle(s, now);
  if (ended.over) return ended;
  if (s.round >= MAX_ROUNDS) return finish(s, null);
  s.round++;
  s.phase = 'night';
  s.endsAt = now + s.settings.nightMs;
  say(s, { k: 'night', round: s.round });
  return s;
}

/** Who has won, if anyone. */
export function winnerOf(s: State): Team | null {
  const alive = living(s);
  const mafia = alive.filter((p) => teamOf(p.role) === 'mafia').length;
  const maniac = alive.some((p) => p.role === 'maniac');
  if (!mafia && !maniac) return 'town';
  if (maniac && alive.length <= 2) return 'maniac';
  if (!maniac && mafia >= alive.length - mafia) return 'mafia';
  return null;
}

function settle(s: State, _now: number): State {
  const w = winnerOf(s);
  return w ? finish(s, w) : s;
}

function finish(s: State, team: Team | null): State {
  s.winner = team;
  s.over = true;
  s.phase = 'ended';
  s.endsAt = 0;
  s.version++;
  say(s, { k: 'win', team });
  return s;
}

/** Did this player's side win? */
export const won = (s: State, pid: string) => {
  const p = find(s, pid);
  return !!p && !!s.winner && teamOf(p.role) === s.winner;
};

// ------------------------------------------------------------------ what each person sees

export interface PlayerView {
  id: string;
  name: string;
  alive: boolean;
  /** Known to this viewer, else null. */
  role: Role | null;
}

export interface View {
  version: number;
  round: number;
  phase: Phase;
  endsAt: number;
  settings: Settings;
  players: PlayerView[];
  log: LogEntry[];
  winner: Team | null;
  over: boolean;
  /** Null for a spectator. */
  me: string | null;
  myRole: Role | null;
  alive: boolean;
  /** Tonight: what I may do, with whom, and what I chose. */
  abilities: { ability: Ability; targets: string[]; chosen: string | null }[];
  /** Mafia only: tonight's kill picks of the team. */
  teamPicks: Record<string, string>;
  checks: CheckResult[];
  silenced: string[];
  ready: string[];
  /** The open vote: who chose whom (null = nobody). */
  votes: Record<string, string | null>;
  canVote: boolean;
  /** Seen by the dead and by everyone at the end. */
  everything: boolean;
}

/** `ghost`: a dead player sees every role (they can only talk to other ghosts). */
export function viewFor(s: State, viewer: string | null): View {
  const me = viewer ? find(s, viewer) : undefined;
  const everything = s.over || (!!me && !me.alive);
  const mafiaEye = !!me && teamOf(me.role) === 'mafia';
  const knows = (p: Player) =>
    everything || p.id === viewer || (mafiaEye && teamOf(p.role) === 'mafia') || (!p.alive && s.settings.revealRoles);
  const night = s.phase === 'night' && !!me?.alive;
  return {
    version: s.version,
    round: s.round,
    phase: s.phase,
    endsAt: s.endsAt,
    settings: s.settings,
    players: s.players.map((p) => ({ id: p.id, name: p.name, alive: p.alive, role: knows(p) ? p.role : null })),
    log: s.log,
    winner: s.winner,
    over: s.over,
    me: me ? me.id : null,
    myRole: me?.role ?? null,
    alive: !!me?.alive,
    abilities: night
      ? ABILITIES[me!.role].map((a) => ({ ability: a, targets: targetsFor(s, me!.id, a), chosen: s.night[me!.id]?.[a] ?? null }))
      : [],
    teamPicks: mafiaEye && s.phase === 'night'
      ? Object.fromEntries(
          s.players.filter((p) => p.alive && teamOf(p.role) === 'mafia' && s.night[p.id]?.kill).map((p) => [p.id, s.night[p.id]!.kill!]),
        )
      : {},
    checks: me ? (s.checks[me.id] ?? []) : [],
    silenced: s.silenced,
    ready: s.ready,
    votes: s.phase === 'vote' ? s.votes : {},
    canVote: s.phase === 'vote' && !!me && voters(s).includes(me.id) && !(me.id in s.votes),
    everything,
  };
}

/** Whom a living player may chat with now: the town by day, the Mafia among itself. */
export function chatChannels(s: State | null, viewer: string | null): ('town' | 'mafia' | 'dead')[] {
  if (!s || s.over) return ['town'];
  const me = viewer ? find(s, viewer) : undefined;
  if (!me || !me.alive) return ['dead'];
  const out: ('town' | 'mafia' | 'dead')[] = [];
  if (s.phase !== 'night') out.push('town');
  if (teamOf(me.role) === 'mafia') out.push('mafia');
  return out;
}

/** May this viewer read a message sent on this channel? */
export function canRead(s: State | null, viewer: string | null, channel: 'town' | 'mafia' | 'dead'): boolean {
  if (channel === 'town') return true;
  if (!s) return false;
  const me = viewer ? find(s, viewer) : undefined;
  if (s.over) return true;
  if (channel === 'dead') return !me || !me.alive;
  return !!me && (teamOf(me.role) === 'mafia' || !me.alive);
}
