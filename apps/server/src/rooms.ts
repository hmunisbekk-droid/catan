import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual, webcrypto } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readRemote, readStoppedAt, remote, writeRemote } from './store';
import { fileURLToPath } from 'node:url';
import {
  COLORS,
  MODES,
  baseScenario,
  applyAction,
  autoAction,
  botAction,
  BOT_LEVELS,
  type BotLevel,
  type BotMemory,
  createGame,
  victoryPoints,
  waitingOn,
  type Action,
  nextLogN,
  type Color,
  type GameSettings,
  type GameState,
  type Mode,
  type Rng,
} from '@hex/engine';

/** Cryptographically secure randomness for dice, shuffles and steals. */
export const secureRng: Rng = () => {
  const a = new Uint32Array(1);
  webcrypto.getRandomValues(a);
  return a[0] / 2 ** 32;
};

export interface User {
  id: string;
  token: string;
  name: string;
  createdAt: number;
}

export interface Seat {
  id: string;
  name: string;
  color: Color;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  /** While disconnected: when the seat stops being held and a vote opens (FR-6.2). */
  holdUntil?: number | null;
  /** A computer player run by the server; always connected and ready. */
  bot?: boolean;
  botLevel?: BotLevel;
}

export type VoteChoice = 'wait' | 'end';

/** Players still here vote to wait for a disconnected player or end the game. */
export interface Vote {
  target: string;
  startedAt: number;
  endsAt: number;
  /** How long the seat is held, for the dialog's wording. */
  holdMs: number;
  votes: Record<string, VoteChoice>;
}

export interface ChatMessage {
  id: number;
  from: string;
  name: string;
  text: string;
  time: number;
  emote?: boolean;
}

export interface Room {
  code: string;
  hostId: string;
  settings: GameSettings;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  seats: Seat[];
  chat: ChatMessage[];
  game: GameState | null;
  kicked: string[];
  createdAt: number;
  /** Who the game is waiting on, and since when (turn timer / AFK skip). */
  waitKey: string;
  waitSince: number;
  vote?: Vote | null;
  history: { gameId: string; mode: Mode; endedAt: number; winner: string | null; players: { id: string; name: string; vp: number }[] }[];
}

const here = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR ?? join(here, '../../../data');
const DATA_FILE = join(DATA_DIR, 'state.json');

export const users = new Map<string, User>(); // token -> user
export const rooms = new Map<string, Room>();

/** Only the newest log lines are kept, so a game can't grow without end. */
const LOG_LINES = 1000;
function trimLog(room: Room) {
  const g = room.game;
  if (g && g.log.length > LOG_LINES) room.game = { ...g, log: g.log.slice(-LOG_LINES) };
}

/** Put saved rooms into memory. A room already in memory is updated in place, because open
 *  connections hold on to the room object. */
function adopt(saved: Room[]) {
  for (const r of saved) {
    for (const s of r.seats) {
      s.connected = !!s.bot;
      s.disconnectedAt = s.bot ? null : Date.now();
      // A restart is not the players' fault: everyone gets a fresh 5 minutes.
      s.holdUntil = null;
    }
    r.vote = null;
    if (r.game) {
      migrate(r.game);
      trimLog(r);
    }
    // No one is here yet: the turn clock starts again when somebody is.
    r.waitSince = Date.now();
    const here = rooms.get(r.code);
    if (here) Object.assign(here, r);
    else rooms.set(r.code, r);
  }
}

// ---- Saving to the free database, and handing games over during an update.
//
// For an update Render starts the new server while the old one is still running, and stops the
// old one only once the new one answers. Until then the old one is still saving moves. So the
// new server takes the games over only when the old one has written its last state (stoppedAt
// is set), and saves nothing itself before that, or it would overwrite newer moves.

const STARTED_AT = Date.now();
/** True once this server owns the saved state. */
let owner = !remote;
let takeover: Promise<void> | null = null;
let stopping = false;
/** Called with the rooms that changed when games are taken over, so players see them. */
let onTakeover: (codes: string[]) => void = () => {};

export async function load(changed?: (codes: string[]) => void) {
  if (changed) onTakeover = changed;
  if (!remote) return loadFile();
  try {
    const saved = await readRemote<Room>();
    adopt(saved?.rooms ?? []);
    written = new Map((saved?.rooms ?? []).map((r) => [r.code, '']));
    console.log(`Loaded ${rooms.size} rooms from the database.`);
    // Nothing saved yet, or the last server shut down cleanly (sleep, earlier update): ours.
    if (!saved || saved.stoppedAt !== null) {
      owner = true;
      // Tell the database that a server is running again, so the next one waits for it.
      if (saved) save();
    } else waitForTakeover();
  } catch (e) {
    // Better to start with no saved games than not at all; saving stays off so nothing
    // saved is overwritten, until the database answers.
    console.error('Could not read saved games', e);
    waitForTakeover();
  }
}

/** Poll until the previous server has saved its last state, then take its games over. */
function waitForTakeover(limitMs = 120_000) {
  takeover ??= (async () => {
    const until = Date.now() + limitMs;
    while (Date.now() < until) {
      try {
        // Ask only whether the old server has stopped; fetch the games once it has.
        const stoppedAt = await readStoppedAt();
        const waiting = stoppedAt === null || (stoppedAt !== undefined && stoppedAt < STARTED_AT - 1000);
        const saved = waiting ? undefined : await readRemote<Room>();
        if (saved === null || (saved && saved.stoppedAt !== null && saved.stoppedAt >= STARTED_AT - 1000)) {
          const codes = (saved?.rooms ?? []).map((r) => r.code);
          // Rooms the old server closed since this one started.
          for (const code of written.keys()) if (!codes.includes(code)) rooms.delete(code);
          adopt(saved?.rooms ?? []);
          written = new Map(codes.map((c) => [c, '']));
          console.log(`Took over ${codes.length} rooms from the previous server.`);
          owner = true;
          onTakeover(codes);
          save();
          return;
        }
      } catch (e) {
        console.error('Could not check saved games', e);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    // The previous server crashed without a last save: what was loaded at start is all there is.
    console.warn('The previous server never handed over; keeping the games loaded at start.');
    owner = true;
    save();
  })();
}

/** Wait (a little) until this server owns the saved games, so a player joining during an
 *  update does not see a room from before the latest moves. */
export async function ready(maxWaitMs = 10_000) {
  if (owner || !takeover) return;
  await Promise.race([takeover, new Promise((r) => setTimeout(r, maxWaitMs))]);
}

function loadFile() {
  if (!existsSync(DATA_FILE)) return;
  try {
    const data = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
    for (const u of data.users ?? []) users.set(u.token, u);
    adopt(data.rooms ?? []);
    console.log(`Loaded ${users.size} users and ${rooms.size} rooms from disk.`);
  } catch (e) {
    console.error('Could not read saved state', e);
  }
}

/** Games saved before scenarios existed get the default scenario state. */
function migrate(g: GameState) {
  if (g.scenario) return;
  g.scenario = { ...baseScenario(), ...(g.mode === 'seas' ? { hasPirate: true, setupRegions: [0], regionBonus: 2 } : {}) };
  g.board.rev ??= 0;
  for (const p of g.players) {
    p.homeRegions ??= [];
    p.vpTokens ??= 0;
    p.cloth ??= 0;
    p.heldHarbors ??= [];
  }
}

const ROOM_KEEP_MS = 3 * 24 * 3600_000;
/** Forget rooms nobody has been in for 3 days, and very old chat, so the saved state stays small. */
export function prune(now = Date.now()) {
  let removed = 0;
  for (const room of rooms.values()) {
    if (room.chat.length > 200) room.chat = room.chat.slice(-200);
    trimLog(room);
    const humans = room.seats.filter((s) => !s.bot);
    if (humans.some((s) => s.connected)) continue;
    const last = Math.max(room.createdAt, room.waitSince || 0, room.chat.at(-1)?.time ?? 0, ...humans.map((s) => s.disconnectedAt ?? 0));
    if (now - last > ROOM_KEEP_MS) {
      rooms.delete(room.code);
      removed++;
    }
  }
  if (removed) save();
  return removed;
}

let saveTimer: NodeJS.Timeout | null = null;
let writing: Promise<void> = Promise.resolve();

/** What the database holds: a fingerprint of each room as last written ('' = unknown). */
let written = new Map<string, string>();
/** The stopped mark as last written; undefined before the first write. */
let writtenStopped: boolean | undefined;
let failures = 0;
const SAVE_EVERY_MS = Number(process.env.SAVE_EVERY_MS ?? 10_000);

/** Send the rooms that changed since the last write, and remove the ones that are gone. The
 *  host and the database both count every byte, so nothing is sent twice. */
async function writeChanges(stopped: boolean) {
  const changed: { code: string; json: string; print: string }[] = [];
  for (const room of rooms.values()) {
    const json = JSON.stringify(room);
    const print = createHash('sha256').update(json).digest('base64');
    if (written.get(room.code) !== print) changed.push({ code: room.code, json, print });
  }
  const gone = [...written.keys()].filter((code) => !rooms.has(code));
  if (!changed.length && !gone.length && writtenStopped === stopped) return;
  await writeRemote({ savedAt: Date.now(), stoppedAt: stopped ? Date.now() : null }, changed, gone);
  for (const c of changed) written.set(c.code, c.print);
  for (const code of gone) written.delete(code);
  writtenStopped = stopped;
}

function writeNow(stopped = false) {
  if (!remote) {
    mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.tmp`;
    writeFileSync(tmp, JSON.stringify({ users: [...users.values()], rooms: [...rooms.values()] }));
    renameSync(tmp, DATA_FILE);
    return Promise.resolve();
  }
  // One write at a time, in order, so an older state never lands after a newer one.
  writing = writing
    .then(() => writeChanges(stopped))
    .then(
      () => void (failures = 0),
      (e) => {
        failures++;
        console.error('Could not save games', e);
      },
    );
  return writing;
}

/** Persist after every action so running games survive a restart. Writes are coalesced: within
 *  50 ms to a file, within 10 s to the database. While the database refuses writes (its free
 *  allowance may be used up), try less and less often, at most 10 minutes apart. */
export function save() {
  if (saveTimer || stopping) return;
  const delay = remote ? Math.min(SAVE_EVERY_MS * 2 ** failures, 600_000) : 50;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (owner) void writeNow();
    // Not ours yet: the takeover saves once it is done.
  }, delay);
}

/** The server is being stopped: write the final state right away and save nothing after it. */
export async function saveFinal() {
  stopping = true;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (owner) await writeNow(true);
}

// ------------------------------------------------------------------ users

const BAD_WORDS = ['fuck', 'shit', 'bitch', 'cunt', 'nigger', 'faggot', 'asshole', 'dick'];
export function clean(text: string) {
  let out = text;
  for (const w of BAD_WORDS) out = out.replace(new RegExp(w, 'gi'), (m) => '*'.repeat(m.length));
  return out;
}

export function validName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const n = name.trim();
  if (n.length < 3 || n.length > 16) return null;
  if (clean(n) !== n) return null;
  return n;
}

// A guest login carries its own id and name, signed with SESSION_SECRET. The server can check
// it without having stored it, so logins keep working after a restart wipes memory (the free
// host keeps no files). Without SESSION_SECRET (local development) a random secret is used,
// and logins last until the server stops.
const SECRET = process.env.SESSION_SECRET || randomBytes(32).toString('hex');
const sign = (body: string) => createHmac('sha256', SECRET).update(body).digest('base64url');

export function createGuest(name: string): User {
  const id = randomUUID();
  const createdAt = Date.now();
  const body = Buffer.from(JSON.stringify({ id, name, createdAt })).toString('base64url');
  const u: User = { id, token: `${body}.${sign(body)}`, name, createdAt };
  users.set(u.token, u);
  save();
  return u;
}

/** The user a login belongs to, or null if it is forged, malformed or unknown. */
export function userFromToken(token: unknown): User | null {
  if (typeof token !== 'string') return null;
  const known = users.get(token);
  if (known) return known;
  const [body, mac, extra] = token.split('.');
  if (!body || !mac || extra !== undefined) return null;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { id, name, createdAt } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof id !== 'string' || typeof name !== 'string' || typeof createdAt !== 'number') return null;
    const u: User = { id, token, name, createdAt };
    users.set(token, u);
    return u;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ rooms

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_CHARS[Math.floor(secureRng() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}

export const DEFAULT_SETTINGS: GameSettings = { mode: 'base', tokenMethod: 'random', separatePhases: false, turnTimer: 0 };

export function sanitizeSettings(input: Partial<GameSettings> | undefined, base: GameSettings): GameSettings {
  const s = { ...base };
  if (!input) return s;
  if (MODES.some((m) => m.id === input.mode)) s.mode = input.mode as GameSettings['mode'];
  if (input.tokenMethod === 'alphabetical' || input.tokenMethod === 'random') s.tokenMethod = input.tokenMethod;
  if (typeof input.separatePhases === 'boolean') s.separatePhases = input.separatePhases;
  if ([0, 60, 90, 120].includes(input.turnTimer as number)) s.turnTimer = input.turnTimer as GameSettings['turnTimer'];
  return s;
}

export function createRoom(host: User, settings?: Partial<GameSettings>, isPublic = false): Room {
  const room: Room = {
    code: newCode(),
    hostId: host.id,
    settings: sanitizeSettings(settings, DEFAULT_SETTINGS),
    isPublic,
    status: 'lobby',
    seats: [],
    chat: [],
    game: null,
    kicked: [],
    createdAt: Date.now(),
    waitKey: '',
    waitSince: Date.now(),
    history: [],
  };
  rooms.set(room.code, room);
  save();
  return room;
}

export function seatUser(room: Room, user: User): Seat | null {
  const existing = room.seats.find((s) => s.id === user.id);
  if (existing) return existing;
  if (room.status !== 'lobby' || room.seats.length >= 4 || room.kicked.includes(user.id)) return null;
  const used = new Set(room.seats.map((s) => s.color));
  const seat: Seat = {
    id: user.id,
    name: uniqueName(room, user.name),
    color: COLORS.find((c) => !used.has(c))!,
    ready: false,
    connected: true,
    disconnectedAt: null,
  };
  room.seats.push(seat);
  return seat;
}

function uniqueName(room: Room, name: string) {
  let n = name;
  let i = 2;
  while (room.seats.some((s) => s.name.toLowerCase() === n.toLowerCase())) n = `${name.slice(0, 14)}${i++}`;
  return n;
}

/** Marks a seat (dis)connected. Returns false when nothing changed. */
const someoneHere = (room: Room) => room.seats.some((s) => !s.bot && s.connected);

/** The first person is back in a game everyone had left: the clocks go on where they stopped. */
function resume(room: Room, now: number) {
  const away = room.seats.filter((s) => !s.bot);
  const paused = now - Math.max(...away.map((s) => s.disconnectedAt ?? 0));
  if (!(paused > 0) || paused >= now) return; // nobody has been here yet
  room.waitSince += paused;
  for (const s of away) if (s.disconnectedAt !== null) s.holdUntil = holdEnds(s) + paused;
}

export function markConnected(room: Room, seat: Seat, connected: boolean, now = Date.now()) {
  if (seat.connected === connected) return false;
  if (connected && room.status === 'playing' && !someoneHere(room)) resume(room, now);
  seat.connected = connected;
  seat.disconnectedAt = connected ? null : now;
  seat.holdUntil = null;
  if (room.vote) settleVote(room, now);
  return true;
}

/** True while at least one person (not a bot) sits at the table. */
const hasPeople = (room: Room) => room.seats.some((s) => !s.bot);

/** Takes a player out of a lobby. Returns true when nobody is left, so the room was removed. */
export function leaveRoom(room: Room, userId: string): boolean {
  if (room.status !== 'lobby') return false;
  room.seats = room.seats.filter((s) => s.id !== userId);
  const people = room.seats.filter((s) => !s.bot);
  if (room.hostId === userId && people.length) room.hostId = people[0].id;
  if (hasPeople(room)) return false;
  rooms.delete(room.code);
  return true;
}

/** How long a lobby keeps the seat of someone who closed the page, so a reload or a short
 *  network drop does not throw them out. */
export const LOBBY_SEAT_MS = Number(process.env.LOBBY_SEAT_MS ?? 90_000);

/** In a lobby, people who have been gone longer than LOBBY_SEAT_MS lose their seat, and a
 *  lobby nobody is left in is removed. Returns 'removed', 'changed' or null. */
export function tidyLobby(room: Room, now = Date.now()): 'removed' | 'changed' | null {
  if (room.status !== 'lobby') return null;
  // A new room is empty until its creator's page connects: give it time to.
  if (!hasPeople(room) && now - room.createdAt < LOBBY_SEAT_MS) return null;
  const gone = room.seats.filter((s) => !s.bot && !s.connected && now - (s.disconnectedAt ?? now) >= LOBBY_SEAT_MS);
  if (!gone.length && hasPeople(room)) return null;
  for (const s of gone) if (leaveRoom(room, s.id)) return 'removed';
  if (!hasPeople(room)) {
    rooms.delete(room.code);
    return 'removed';
  }
  return 'changed';
}

export function startGame(room: Room) {
  const n = room.seats.length;
  if (n < 3 || n > 4) throw new Error('Need 3 or 4 players');
  if (!room.seats.every((s) => s.ready)) throw new Error('Everyone must be ready');
  room.game = createGame({
    id: randomUUID(),
    players: room.seats.map((s) => ({ id: s.id, name: s.name, color: s.color })),
    settings: room.settings,
    rng: secureRng,
  });
  room.status = 'playing';
  touchWait(room, true);
}

export function act(room: Room, pid: string, action: Action) {
  if (!room.game) throw new Error('No game running');
  room.game = applyAction(room.game, pid, action, secureRng);
  afterAction(room);
}

function afterAction(room: Room) {
  const g = room.game!;
  touchWait(room);
  if (g.phase === 'ended' && room.status === 'playing') {
    room.status = 'finished';
    room.history.push({
      gameId: g.id,
      mode: g.mode,
      endedAt: Date.now(),
      winner: g.winner,
      players: g.players.map((p) => ({ id: p.id, name: p.name, vp: victoryPoints(g, p.id) })),
    });
  }
  save();
}

function currentWaitKey(g: GameState) {
  return `${g.phase}:${g.turn.number}:${g.turn.active}:${g.setup?.index ?? ''}:${waitingOn(g).join(',')}`;
}

function touchWait(room: Room, force = false) {
  if (!room.game) return;
  const key = currentWaitKey(room.game);
  if (force || key !== room.waitKey) {
    room.waitKey = key;
    room.waitSince = Date.now();
  }
}

export const AFK_SKIP_MS = 60_000;

/** When the current wait ends automatically (turn timer, or a disconnected player). Never while
 *  nobody is here: an abandoned game is paused, or it would play itself for days. */
export function deadline(room: Room): number | null {
  const g = room.game;
  if (!g || room.status !== 'playing' || !someoneHere(room)) return null;
  const times: number[] = [];
  if (room.settings.turnTimer) times.push(room.waitSince + room.settings.turnTimer * 1000);
  for (const pid of waitingOn(g)) {
    const seat = room.seats.find((s) => s.id === pid);
    if (seat && !seat.connected) times.push(Math.max(room.waitSince, seat.disconnectedAt ?? 0) + AFK_SKIP_MS);
  }
  return times.length ? Math.min(...times) : null;
}

/** Called every second: makes random required choices when time runs out. */
export function tick(room: Room): boolean {
  const d = deadline(room);
  if (d === null || Date.now() < d) return false;
  const g = room.game!;
  const auto = autoAction(g, secureRng);
  if (!auto) return false;
  try {
    room.game = applyAction(g, auto.pid, auto.action, secureRng);
    room.game.log.push({ n: nextLogN(room.game), text: `⏱ Time ran out — automatic move for ${g.players.find((p) => p.id === auto.pid)?.name}.` });
  } catch (e) {
    console.error('auto action failed', e);
    return false;
  }
  afterAction(room);
  return true;
}

// ------------------------------------------------------------ disconnect vote

/** How long a disconnected player's seat is held before the others vote (FR-6.2). */
export const SEAT_HOLD_MS = Number(process.env.SEAT_HOLD_MS ?? 5 * 60_000);
/** How long the vote stays open; players who don't vote count as "wait". */
export const VOTE_MS = Number(process.env.VOTE_MS ?? 60_000);

const seatName = (room: Room, id: string) => room.seats.find((s) => s.id === id)?.name ?? 'A player';

/** "5 minutes", "1 minute", "4 seconds". */
export function duration(ms: number) {
  const [n, unit] = ms >= 60_000 ? [Math.round(ms / 60_000), 'minute'] : [Math.round(ms / 1000), 'second'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

function holdEnds(seat: Seat) {
  return seat.holdUntil ?? (seat.disconnectedAt ?? Date.now()) + SEAT_HOLD_MS;
}

/** Seated players who are here and can vote. */
export function voters(room: Room) {
  return room.seats.filter((s) => s.connected && !s.bot && s.id !== room.vote?.target).map((s) => s.id);
}

function note(room: Room, text: string) {
  const g = room.game!;
  room.game = { ...g, version: g.version + 1, log: [...g.log, { n: nextLogN(g), text }] };
}

/** Records a vote. Returns an error message, or null when it counted. */
export function castVote(room: Room, userId: string, choice: VoteChoice, now = Date.now()): string | null {
  if (!room.vote || room.status !== 'playing') return 'There is no vote right now';
  if (choice !== 'wait' && choice !== 'end') return 'Invalid choice';
  if (!voters(room).includes(userId)) return 'You cannot vote in this room';
  room.vote.votes[userId] = choice;
  settleVote(room, now);
  save();
  return null;
}

/**
 * Opens, cancels or settles the vote. More than half of the voters choosing "end"
 * ends the game; otherwise waiting wins (ties, and anyone who didn't vote, count as wait).
 * Returns true when something changed.
 */
export function settleVote(room: Room, now = Date.now()): boolean {
  if (room.status !== 'playing' || !room.game) return false;
  const v = room.vote;
  if (!v) {
    if (!voters(room).length) return false; // nobody here to vote
    const gone = room.seats.find((s) => !s.connected && s.disconnectedAt !== null && now >= holdEnds(s));
    if (!gone) return false;
    room.vote = { target: gone.id, startedAt: now, endsAt: now + VOTE_MS, holdMs: SEAT_HOLD_MS, votes: {} };
    note(room, `🗳 ${gone.name} has been away for ${duration(SEAT_HOLD_MS)}. Vote to wait or to end the game.`);
    return true;
  }
  const target = room.seats.find((s) => s.id === v.target);
  const vs = voters(room);
  if (!target || target.connected || !vs.length) {
    room.vote = null;
    if (target?.connected) note(room, `🗳 ${target.name} is back — the vote is cancelled.`);
    return true;
  }
  const ends = vs.filter((id) => v.votes[id] === 'end').length;
  const waits = vs.filter((id) => v.votes[id] === 'wait').length;
  if (ends * 2 > vs.length) {
    room.vote = null;
    const g = room.game;
    room.game = {
      ...g,
      phase: 'ended',
      winner: null,
      version: g.version + 1,
      log: [...g.log, { n: nextLogN(g), text: `🗳 The players voted to end the game after ${target.name} left. No one wins.` }],
    };
    afterAction(room);
    return true;
  }
  if (waits * 2 >= vs.length || now >= v.endsAt) {
    room.vote = null;
    target.holdUntil = now + SEAT_HOLD_MS;
    note(room, `🗳 The players will wait ${duration(SEAT_HOLD_MS)} more for ${seatName(room, target.id)}.`);
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ bots

const BOT_NAMES = ['Bot Ada', 'Bot Bram', 'Bot Cleo', 'Bot Dex', 'Bot Esme', 'Bot Finn'];
/** Pause between a bot's moves, so people can follow what it does. */
export const BOT_DELAY_MS = Number(process.env.BOT_DELAY_MS ?? 800);
const botLastMove = new Map<string, number>();
const botTurnMoves = new Map<string, { turn: number; n: number }>();
const botMemory = new Map<string, BotMemory>();
/** How long a hard bot waits for answers to its trade offer. */
export const BOT_TRADE_WAIT_MS = Number(process.env.BOT_TRADE_WAIT_MS ?? 8000);

/** Changes a bot's difficulty (lobby only). */
export function setBotLevel(room: Room, botId: string, level: BotLevel): string | null {
  if (room.status !== 'lobby') return 'The game has already started';
  const seat = room.seats.find((s) => s.id === botId && s.bot);
  if (!seat) return 'No such bot';
  if (!BOT_LEVELS.includes(level)) return 'Unknown level';
  seat.botLevel = level;
  save();
  return null;
}

/** Adds a computer player to a lobby. Returns an error message, or null. */
export function addBot(room: Room, level: BotLevel = 'normal'): string | null {
  if (room.status !== 'lobby') return 'The game has already started';
  if (room.seats.length >= 4) return 'The room is full';
  const used = new Set(room.seats.map((s) => s.color));
  const name = BOT_NAMES.find((n) => !room.seats.some((s) => s.name === n)) ?? 'Bot';
  room.seats.push({
    id: `bot-${randomUUID()}`,
    name: uniqueName(room, name),
    color: COLORS.find((c) => !used.has(c))!,
    ready: true,
    connected: true,
    disconnectedAt: null,
    bot: true,
    botLevel: BOT_LEVELS.includes(level) ? level : 'normal',
  });
  save();
  return null;
}

/**
 * Makes at most one bot move per call (called a few times a second). Bots pause
 * while no person in the room is connected, so an abandoned game doesn't run on.
 */
export function botTick(room: Room, now = Date.now()): boolean {
  const g = room.game;
  if (!g || room.status !== 'playing' || room.vote) return false;
  const bots = room.seats.filter((s) => s.bot);
  if (!bots.length || !room.seats.some((s) => !s.bot && s.connected)) return false;
  if (now - (botLastMove.get(room.code) ?? 0) < BOT_DELAY_MS) return false;
  const waiting = waitingOn(g);
  // Bots answer trade offers first, so a bot waiting on its own offer hears back.
  const due = bots.find((b) => g.tradeOffers.some((o) => o.to.includes(b.id) && !o.responses[b.id] && o.from !== b.id)) ?? bots.find((b) => waiting.includes(b.id));
  if (!due) return false;

  let memory = botMemory.get(due.id);
  if (!memory) botMemory.set(due.id, (memory = {}));
  const move = botAction(g, due.id, secureRng, { level: due.botLevel ?? 'normal', memory, now, tradeWaitMs: BOT_TRADE_WAIT_MS });
  // Waiting for answers to its trade offer: nothing to do yet.
  if (move === 'wait') return false;

  // Safety net: a bot that keeps acting within one turn ends it.
  const count = botTurnMoves.get(room.code);
  const n = count?.turn === g.turn.number ? count.n + 1 : 1;
  botTurnMoves.set(room.code, { turn: g.turn.number, n });

  let action = n > 60 ? null : move;
  let pid = due.id;
  try {
    if (!action) throw new Error('no bot move');
    room.game = applyAction(g, pid, action, secureRng);
  } catch (e) {
    // Fall back to the same automatic move the turn timer would make.
    const auto = autoAction(g, secureRng);
    if (auto && room.seats.find((s) => s.id === auto.pid)?.bot) {
      [pid, action] = [auto.pid, auto.action];
      room.game = applyAction(g, pid, action, secureRng);
    } else {
      const offer = g.tradeOffers.find((o) => o.to.includes(due.id) && !o.responses[due.id]);
      if (!offer) return false;
      room.game = applyAction(g, due.id, { type: 'respondTrade', offerId: offer.id, response: 'decline' }, secureRng);
    }
  }
  botLastMove.set(room.code, now);
  afterAction(room);
  return true;
}

export function roomInfo(room: Room) {
  return {
    code: room.code,
    hostId: room.hostId,
    settings: room.settings,
    isPublic: room.isPublic,
    status: room.status,
    seats: room.seats,
    deadline: deadline(room),
    vote: room.vote ?? null,
    history: room.history,
  };
}
