// Mafia rooms: lobby, seats, chat channels and the game, with the server as the narrator.
//
// Kept apart from the settling game's rooms. Logins are the same guest logins. Rooms live in
// memory only: a Mafia game lasts minutes, and a restart ends it.

import type express from 'express';
import type { Server, Socket } from 'socket.io';
import {
  act,
  advance,
  canRead,
  chatChannels,
  cleanSettings,
  createGame,
  DEFAULT_SETTINGS,
  MafiaError,
  MAX_PLAYERS,
  MIN_PLAYERS,
  viewFor,
  type Move,
  type Settings,
  type State,
} from '@hex/mafia';
import { clean, rooms as hexRooms, userFromToken, type User } from './rooms';
import { randomInt } from 'node:crypto';

type Channel = 'town' | 'mafia' | 'dead';

export interface MafiaSeat {
  id: string;
  name: string;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface MafiaChat {
  id: number;
  from: string;
  name: string;
  text: string;
  time: number;
  channel: Channel;
}

export interface MafiaRoom {
  code: string;
  hostId: string;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  settings: Settings;
  /** A video call for players who are not in one room (shown to everyone seated). */
  callUrl: string;
  /** Off for a group sitting together, who talk out loud. */
  chatOn: boolean;
  seats: MafiaSeat[];
  kicked: string[];
  chat: MafiaChat[];
  game: State | null;
  createdAt: number;
  touchedAt: number;
}

export const mafiaRooms = new Map<string, MafiaRoom>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_CHARS[randomInt(CODE_CHARS.length)];
    if (!mafiaRooms.has(c) && !hexRooms.has(c)) return c;
  }
}

const rng = () => randomInt(2 ** 31) / 2 ** 31;

export function createMafiaRoom(host: User, isPublic: boolean, now = Date.now()): MafiaRoom {
  const room: MafiaRoom = {
    code: newCode(),
    hostId: host.id,
    isPublic,
    status: 'lobby',
    settings: { ...DEFAULT_SETTINGS },
    callUrl: '',
    chatOn: true,
    seats: [],
    kicked: [],
    chat: [],
    game: null,
    createdAt: now,
    touchedAt: now,
  };
  mafiaRooms.set(room.code, room);
  return room;
}

/** A web address for the call, or '' if it isn't one. */
export function cleanCallUrl(input: unknown): string {
  if (typeof input !== 'string') return '';
  const text = input.trim().slice(0, 300);
  if (!text) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

export function seatMafiaUser(room: MafiaRoom, user: User): MafiaSeat | null {
  const seat = room.seats.find((s) => s.id === user.id);
  if (seat) return seat;
  if (room.status !== 'lobby' || room.seats.length >= MAX_PLAYERS || room.kicked.includes(user.id)) return null;
  let name = user.name;
  for (let i = 2; room.seats.some((s) => s.name === name); i++) name = `${user.name} ${i}`;
  const s: MafiaSeat = { id: user.id, name, ready: false, connected: false, disconnectedAt: null };
  room.seats.push(s);
  return s;
}

export function startMafia(room: MafiaRoom, now = Date.now()) {
  if (room.status !== 'lobby') throw new Error('The game has already started');
  const n = room.seats.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new Error(`Mafia needs ${MIN_PLAYERS}–${MAX_PLAYERS} players`);
  if (!room.seats.every((s) => s.ready)) throw new Error('Everyone must be ready');
  room.game = createGame(room.seats, room.settings, now, rng);
  room.status = 'playing';
  room.chat = [];
}

/** Lobby seats of people who closed the page are freed after a while; an empty room goes. */
export const MAFIA_SEAT_MS = Number(process.env.LOBBY_SEAT_MS ?? 90_000);
const IDLE_MS = 2 * 3600_000;

/** 'removed' when the room is gone, 'changed' when its seats changed. */
export function tidyMafia(room: MafiaRoom, now = Date.now()): 'removed' | 'changed' | null {
  const here = room.seats.some((s) => s.connected);
  if (!here && now - room.touchedAt > IDLE_MS) {
    mafiaRooms.delete(room.code);
    return 'removed';
  }
  if (room.status !== 'lobby') return null;
  // The creator never came: the first one seated runs the room.
  if (room.seats.length && !room.seats.some((s) => s.id === room.hostId) && now - room.createdAt >= MAFIA_SEAT_MS) {
    room.hostId = room.seats[0].id;
    return 'changed';
  }
  if (!room.seats.length) {
    if (now - room.createdAt < MAFIA_SEAT_MS) return null;
    mafiaRooms.delete(room.code);
    return 'removed';
  }
  const gone = room.seats.filter((s) => !s.connected && now - (s.disconnectedAt ?? now) >= MAFIA_SEAT_MS);
  if (!gone.length) return null;
  room.seats = room.seats.filter((s) => !gone.includes(s));
  if (!room.seats.length) {
    mafiaRooms.delete(room.code);
    return 'removed';
  }
  if (!room.seats.some((s) => s.id === room.hostId)) room.hostId = room.seats[0].id;
  return 'changed';
}

export function mafiaRoomInfo(room: MafiaRoom, viewer: string | null) {
  const seated = !!viewer && room.seats.some((s) => s.id === viewer);
  return {
    code: room.code,
    hostId: room.hostId,
    isPublic: room.isPublic,
    status: room.status,
    settings: room.settings,
    // Only for the players: a stranger watching gets no call link.
    callUrl: seated ? room.callUrl : '',
    chatOn: room.chatOn,
    seats: room.seats.map(({ id, name, ready, connected }) => ({ id, name, ready, connected })),
  };
}

// ------------------------------------------------------------------ the wiring

interface Conn {
  user: User;
  room: MafiaRoom | null;
  lastChat: number;
  bucket: { tokens: number; at: number };
}

export function attachMafia(app: express.Express, io: Server) {
  const conns = new Map<string, Conn>();
  const auth = (req: express.Request) => userFromToken(req.headers.authorization?.replace(/^Bearer /, ''));

  app.post('/api/mafia/rooms', (req, res) => {
    const u = auth(req);
    if (!u) return res.status(401).json({ error: 'Not signed in' });
    const room = createMafiaRoom(u, !!req.body?.isPublic);
    res.json({ code: room.code });
  });

  app.get('/api/mafia/rooms', (_req, res) => {
    res.json(
      [...mafiaRooms.values()]
        .filter((r) => r.isPublic && r.status === 'lobby' && r.seats.length < MAX_PLAYERS && r.seats.length > 0)
        .map((r) => ({ code: r.code, players: r.seats.length, host: r.seats.find((s) => s.id === r.hostId)?.name ?? '' })),
    );
  });

  app.get('/api/mafia/rooms/:code', (req, res) => {
    const room = mafiaRooms.get(req.params.code.toUpperCase());
    if (!room) return res.status(404).json({ error: 'Room not found' });
    res.json(mafiaRoomInfo(room, null));
  });

  const inRoom = (room: MafiaRoom) => [...conns].filter(([, c]) => c.room === room);

  function broadcast(room: MafiaRoom) {
    room.touchedAt = Date.now();
    for (const [sid, c] of inRoom(room)) {
      const sock = io.sockets.sockets.get(sid);
      if (!sock) continue;
      sock.emit('mafia:room', mafiaRoomInfo(room, c.user.id));
      const seated = room.game?.players.some((p) => p.id === c.user.id);
      sock.emit('mafia:state', room.game ? viewFor(room.game, seated ? c.user.id : null) : null);
    }
  }

  function setConnected(room: MafiaRoom, userId: string) {
    const seat = room.seats.find((s) => s.id === userId);
    if (!seat) return;
    const now = inRoom(room).some(([, c]) => c.user.id === userId);
    if (seat.connected === now) return;
    seat.connected = now;
    seat.disconnectedAt = now ? null : Date.now();
  }

  const viewerOf = (room: MafiaRoom, c: Conn) => (room.game?.players.some((p) => p.id === c.user.id) ? c.user.id : null);

  function sendChat(room: MafiaRoom, msg: MafiaChat) {
    for (const [sid, c] of inRoom(room)) {
      if (canRead(room.game, viewerOf(room, c), msg.channel)) io.sockets.sockets.get(sid)?.emit('mafia:chat', msg);
    }
  }

  const ok = (c: Conn) => {
    const now = Date.now();
    c.bucket.tokens = Math.min(20, c.bucket.tokens + ((now - c.bucket.at) / 1000) * 10);
    c.bucket.at = now;
    if (c.bucket.tokens < 1) return false;
    c.bucket.tokens--;
    return true;
  };

  io.on('connection', (socket: Socket) => {
    const user = userFromToken(socket.handshake.auth?.token);
    if (!user) return; // the settling game's handler answers and disconnects
    const c: Conn = { user, room: null, lastChat: 0, bucket: { tokens: 20, at: Date.now() } };
    conns.set(socket.id, c);
    const err = (message: string) => socket.emit('mafia:error', { message });
    const host = () => (c.room?.hostId === user.id ? c.room : (err('Only the host can do that'), null));
    const lobby = () => {
      const r = host();
      if (r && r.status !== 'lobby') return err('The game has already started'), null;
      return r;
    };

    socket.on('mafia:join', ({ code }: { code?: string } = {}) => {
      const room = mafiaRooms.get(String(code ?? '').toUpperCase());
      if (!room) return socket.emit('mafia:notFound');
      c.room = room;
      const seat = seatMafiaUser(room, user);
      if (!seat && room.kicked.includes(user.id)) socket.emit('mafia:kicked');
      setConnected(room, user.id);
      const viewer = viewerOf(room, c);
      socket.emit('mafia:chatHistory', room.chat.filter((m) => canRead(room.game, viewer, m.channel)).slice(-150));
      broadcast(room);
    });

    // The page waits for this answer before it disconnects, or the leave can be lost.
    socket.on('mafia:leave', (done?: unknown) => {
      const ack = () => typeof done === 'function' && done();
      const room = c.room;
      if (!room) return ack();
      c.room = null;
      if (room.status === 'lobby') {
        room.seats = room.seats.filter((s) => s.id !== user.id);
        if (!room.seats.length) {
          mafiaRooms.delete(room.code);
          for (const [sid] of inRoom(room)) io.sockets.sockets.get(sid)?.emit('mafia:closed');
          return ack();
        }
        if (room.hostId === user.id) room.hostId = room.seats[0].id;
      } else setConnected(room, user.id);
      broadcast(room);
      ack();
    });

    socket.on('mafia:ready', ({ ready }: { ready?: boolean } = {}) => {
      const room = c.room;
      const seat = room?.status === 'lobby' && room.seats.find((s) => s.id === user.id);
      if (!room || !seat) return;
      seat.ready = !!ready;
      broadcast(room);
    });

    socket.on('mafia:settings', (p: { settings?: unknown; isPublic?: boolean; callUrl?: unknown; chatOn?: boolean } = {}) => {
      const room = lobby();
      if (!room) return;
      if (p.settings !== undefined) {
        room.settings = cleanSettings(p.settings, room.settings);
        for (const s of room.seats) s.ready = false;
      }
      if (typeof p.isPublic === 'boolean') room.isPublic = p.isPublic;
      if (p.callUrl !== undefined) room.callUrl = cleanCallUrl(p.callUrl);
      if (typeof p.chatOn === 'boolean') room.chatOn = p.chatOn;
      broadcast(room);
    });

    socket.on('mafia:kick', ({ playerId }: { playerId?: string } = {}) => {
      const room = lobby();
      if (!room || !playerId || playerId === user.id) return;
      room.seats = room.seats.filter((s) => s.id !== playerId);
      room.kicked.push(playerId);
      for (const [sid, o] of inRoom(room)) if (o.user.id === playerId) io.sockets.sockets.get(sid)?.emit('mafia:kicked');
      broadcast(room);
    });

    socket.on('mafia:start', () => {
      const room = lobby();
      if (!room) return;
      try {
        startMafia(room);
      } catch (e) {
        return err((e as Error).message);
      }
      for (const [sid] of inRoom(room)) io.sockets.sockets.get(sid)?.emit('mafia:chatHistory', []);
      broadcast(room);
    });

    socket.on('mafia:act', ({ move }: { move?: Move } = {}) => {
      const room = c.room;
      if (!room?.game || !move) return;
      if (!ok(c)) return err('Too many actions');
      try {
        room.game = act(room.game, user.id, move, Date.now(), rng);
      } catch (e) {
        if (e instanceof MafiaError) return err(e.message);
        console.error(e);
        return err('Something went wrong');
      }
      if (room.game.over) room.status = 'finished';
      broadcast(room);
    });

    socket.on('mafia:chat', ({ text, channel }: { text?: string; channel?: Channel } = {}) => {
      const room = c.room;
      if (!room || typeof text !== 'string') return;
      const viewer = viewerOf(room, c);
      const seated = room.seats.some((s) => s.id === user.id);
      // In the lobby and after the game everyone at the table talks; spectators join the dead.
      const allowed: Channel[] = !room.game || room.game.over ? (seated ? ['town'] : ['dead']) : viewer ? chatChannels(room.game, viewer) : ['dead'];
      const ch = channel && allowed.includes(channel) ? channel : allowed[0];
      if (!ch) return err('You cannot talk now');
      if (!room.chatOn && ch === 'town' && room.status === 'playing') return err('Chat is off: talk out loud');
      const now = Date.now();
      if (now - c.lastChat < 800) return err('Slow down (1 message per second)');
      c.lastChat = now;
      const t = clean(text.trim().slice(0, 300));
      if (!t) return;
      const name = room.seats.find((s) => s.id === user.id)?.name ?? `${user.name} 👁`;
      const msg: MafiaChat = { id: (room.chat.at(-1)?.id ?? 0) + 1, from: user.id, name, text: t, time: now, channel: ch };
      room.chat.push(msg);
      if (room.chat.length > 400) room.chat.splice(0, room.chat.length - 400);
      sendChat(room, msg);
    });

    // After a game anyone at the table can bring everyone back to the lobby.
    socket.on('mafia:again', () => {
      const room = c.room;
      if (!room || room.status !== 'finished' || !room.seats.some((s) => s.id === user.id)) return;
      room.status = 'lobby';
      room.game = null;
      room.chat = [];
      for (const s of room.seats) s.ready = false;
      for (const [sid] of inRoom(room)) io.sockets.sockets.get(sid)?.emit('mafia:chatHistory', []);
      broadcast(room);
    });

    socket.on('disconnect', () => {
      conns.delete(socket.id);
      if (c.room) {
        setConnected(c.room, user.id);
        broadcast(c.room);
      }
    });
  });

  // The narrator's clock: ends nights, talks and votes whose time is up.
  setInterval(() => {
    const now = Date.now();
    for (const room of mafiaRooms.values()) {
      try {
        const t = tidyMafia(room, now);
        if (t === 'removed') {
          for (const [sid] of inRoom(room)) io.sockets.sockets.get(sid)?.emit('mafia:closed');
          continue;
        }
        let changed = t === 'changed';
        if (room.game && room.status === 'playing') {
          const next = advance(room.game, now, rng);
          if (next) {
            room.game = next;
            if (next.over) room.status = 'finished';
            changed = true;
          }
        }
        if (changed) broadcast(room);
      } catch (e) {
        console.error(`mafia tick failed in room ${room.code}`, e);
      }
    }
  }, 1000).unref();
}
