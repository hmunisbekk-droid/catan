// 101 rooms: lobby, seats (people and bots), chat and the game. The server deals, keeps the
// deck secret and plays for bots and for anyone whose time runs out.
//
// Kept apart from the other games' rooms; same guest logins. In memory only: a game lasts
// minutes, and a restart ends it.

import type express from 'express';
import type { Server, Socket } from 'socket.io';
import { randomInt, randomUUID } from 'node:crypto';
import {
  act,
  advance,
  cleanSettings,
  createGame,
  DEFAULT_SETTINGS,
  GameError,
  MAX_PLAYERS,
  MIN_PLAYERS,
  viewFor,
  type Move,
  type Settings,
  type State,
} from '@hex/sto';
import { clean, rooms as hexRooms, userFromToken, type User } from './rooms';
import { mafiaRooms } from './mafia';

export interface StoSeat {
  id: string;
  name: string;
  bot: boolean;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface StoChat {
  id: number;
  from: string;
  name: string;
  text: string;
  time: number;
}

export interface StoRoom {
  code: string;
  hostId: string;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  settings: Settings;
  seats: StoSeat[];
  kicked: string[];
  chat: StoChat[];
  game: State | null;
  createdAt: number;
  touchedAt: number;
}

export const stoRooms = new Map<string, StoRoom>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_CHARS[randomInt(CODE_CHARS.length)];
    if (!stoRooms.has(c) && !mafiaRooms.has(c) && !hexRooms.has(c)) return c;
  }
}

const rng = () => randomInt(2 ** 31) / 2 ** 31;
const BOT_NAMES = ['Bot Ada', 'Bot Bram', 'Bot Cleo', 'Bot Dex', 'Bot Esme', 'Bot Finn'];

export function createStoRoom(host: User, isPublic: boolean, now = Date.now()): StoRoom {
  const room: StoRoom = {
    code: newCode(),
    hostId: host.id,
    isPublic,
    status: 'lobby',
    settings: { ...DEFAULT_SETTINGS },
    seats: [],
    kicked: [],
    chat: [],
    game: null,
    createdAt: now,
    touchedAt: now,
  };
  stoRooms.set(room.code, room);
  return room;
}

export function seatStoUser(room: StoRoom, user: User): StoSeat | null {
  const seat = room.seats.find((s) => s.id === user.id);
  if (seat) return seat;
  if (room.status !== 'lobby' || room.seats.length >= MAX_PLAYERS || room.kicked.includes(user.id)) return null;
  let name = user.name;
  for (let i = 2; room.seats.some((s) => s.name === name); i++) name = `${user.name} ${i}`;
  const s: StoSeat = { id: user.id, name, bot: false, ready: false, connected: false, disconnectedAt: null };
  room.seats.push(s);
  return s;
}

export function addStoBot(room: StoRoom) {
  if (room.status !== 'lobby' || room.seats.length >= MAX_PLAYERS) return null;
  const name = BOT_NAMES.find((n) => !room.seats.some((s) => s.name === n)) ?? 'Bot';
  const s: StoSeat = { id: 'bot-' + randomUUID(), name, bot: true, ready: true, connected: true, disconnectedAt: null };
  room.seats.push(s);
  return s;
}

export function startSto(room: StoRoom, now = Date.now()) {
  if (room.status !== 'lobby') throw new Error('The game has already started');
  const n = room.seats.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new Error(`101 needs ${MIN_PLAYERS}–${MAX_PLAYERS} players`);
  if (!room.seats.every((s) => s.ready)) throw new Error('Everyone must be ready');
  room.game = createGame(room.seats, room.settings, now, rng);
  room.status = 'playing';
}

export const STO_SEAT_MS = Number(process.env.LOBBY_SEAT_MS ?? 90_000);
const IDLE_MS = 2 * 3600_000;
const people = (room: StoRoom) => room.seats.filter((s) => !s.bot);

/** 'removed' when the room is gone, 'changed' when its seats changed. */
export function tidySto(room: StoRoom, now = Date.now()): 'removed' | 'changed' | null {
  const here = people(room).some((s) => s.connected);
  // Nobody left but bots, or nobody back for hours: the room goes.
  if (!here && (now - room.touchedAt > IDLE_MS || (room.status !== 'lobby' && people(room).every((s) => now - (s.disconnectedAt ?? now) > 10 * 60_000)))) {
    stoRooms.delete(room.code);
    return 'removed';
  }
  if (room.status !== 'lobby') return null;
  if (!people(room).length) {
    if (now - room.createdAt < STO_SEAT_MS) return null;
    stoRooms.delete(room.code);
    return 'removed';
  }
  let changed = false;
  if (!room.seats.some((s) => s.id === room.hostId) && now - room.createdAt >= STO_SEAT_MS) {
    room.hostId = people(room)[0].id;
    changed = true;
  }
  const gone = room.seats.filter((s) => !s.bot && !s.connected && now - (s.disconnectedAt ?? now) >= STO_SEAT_MS);
  if (!gone.length) return changed ? 'changed' : null;
  room.seats = room.seats.filter((s) => !gone.includes(s));
  if (!people(room).length) {
    stoRooms.delete(room.code);
    return 'removed';
  }
  if (!room.seats.some((s) => s.id === room.hostId)) room.hostId = people(room)[0].id;
  return 'changed';
}

export function stoRoomInfo(room: StoRoom) {
  return {
    code: room.code,
    hostId: room.hostId,
    isPublic: room.isPublic,
    status: room.status,
    settings: room.settings,
    seats: room.seats.map(({ id, name, bot, ready, connected }) => ({ id, name, bot, ready, connected })),
  };
}

// ------------------------------------------------------------------ the wiring

interface Conn {
  user: User;
  room: StoRoom | null;
  lastChat: number;
  bucket: { tokens: number; at: number };
}

export function attachSto(app: express.Express, io: Server) {
  const conns = new Map<string, Conn>();
  const auth = (req: express.Request) => userFromToken(req.headers.authorization?.replace(/^Bearer /, ''));

  app.post('/api/101/rooms', (req, res) => {
    const u = auth(req);
    if (!u) return res.status(401).json({ error: 'Not signed in' });
    const room = createStoRoom(u, !!req.body?.isPublic);
    res.json({ code: room.code });
  });

  app.get('/api/101/rooms', (_req, res) => {
    res.json(
      [...stoRooms.values()]
        .filter((r) => r.isPublic && r.status === 'lobby' && r.seats.length < MAX_PLAYERS && people(r).length > 0)
        .map((r) => ({ code: r.code, players: r.seats.length, host: r.seats.find((s) => s.id === r.hostId)?.name ?? '' })),
    );
  });

  app.get('/api/101/rooms/:code', (req, res) => {
    const room = stoRooms.get(req.params.code.toUpperCase());
    if (!room) return res.status(404).json({ error: 'Room not found' });
    res.json(stoRoomInfo(room));
  });

  const inRoom = (room: StoRoom) => [...conns].filter(([, c]) => c.room === room);
  const toRoom = (room: StoRoom, event: string, payload?: unknown) => {
    for (const [sid] of inRoom(room)) io.sockets.sockets.get(sid)?.emit(event, payload);
  };

  function broadcast(room: StoRoom) {
    room.touchedAt = Date.now();
    const info = stoRoomInfo(room);
    for (const [sid, c] of inRoom(room)) {
      const sock = io.sockets.sockets.get(sid);
      if (!sock) continue;
      sock.emit('sto:room', info);
      sock.emit('sto:state', room.game ? viewFor(room.game, c.user.id) : null);
    }
  }

  function setConnected(room: StoRoom, userId: string) {
    const seat = room.seats.find((s) => s.id === userId);
    if (!seat) return;
    const now = inRoom(room).some(([, c]) => c.user.id === userId);
    if (seat.connected === now) return;
    seat.connected = now;
    seat.disconnectedAt = now ? null : Date.now();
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
    const err = (message: string) => socket.emit('sto:error', { message });
    const lobby = () => {
      const r = c.room;
      if (!r || r.hostId !== user.id) return err('Only the host can do that'), null;
      if (r.status !== 'lobby') return err('The game has already started'), null;
      return r;
    };

    socket.on('sto:join', ({ code }: { code?: string } = {}) => {
      const room = stoRooms.get(String(code ?? '').toUpperCase());
      if (!room) return socket.emit('sto:notFound');
      c.room = room;
      const seat = seatStoUser(room, user);
      if (!seat && room.kicked.includes(user.id)) socket.emit('sto:kicked');
      setConnected(room, user.id);
      socket.emit('sto:chatHistory', room.chat.slice(-150));
      broadcast(room);
    });

    // The page waits for this answer before it disconnects, or the leave can be lost.
    socket.on('sto:leave', (done?: unknown) => {
      const ack = () => typeof done === 'function' && done();
      const room = c.room;
      if (!room) return ack();
      c.room = null;
      if (room.status === 'lobby') {
        room.seats = room.seats.filter((s) => s.id !== user.id);
        if (!people(room).length) {
          stoRooms.delete(room.code);
          toRoom(room, 'sto:closed');
          return ack();
        }
        if (room.hostId === user.id) room.hostId = people(room)[0].id;
      } else setConnected(room, user.id);
      broadcast(room);
      ack();
    });

    socket.on('sto:ready', ({ ready }: { ready?: boolean } = {}) => {
      const room = c.room;
      const seat = room?.status === 'lobby' && room.seats.find((s) => s.id === user.id);
      if (!room || !seat) return;
      seat.ready = !!ready;
      broadcast(room);
    });

    socket.on('sto:settings', (p: { settings?: unknown; isPublic?: boolean } = {}) => {
      const room = lobby();
      if (!room) return;
      if (p.settings !== undefined) {
        room.settings = cleanSettings(p.settings, room.settings);
        for (const s of room.seats) if (!s.bot) s.ready = false;
      }
      if (typeof p.isPublic === 'boolean') room.isPublic = p.isPublic;
      broadcast(room);
    });

    socket.on('sto:addBot', () => {
      const room = lobby();
      if (!room) return;
      if (!addStoBot(room)) return err('The table is full');
      broadcast(room);
    });

    socket.on('sto:kick', ({ playerId }: { playerId?: string } = {}) => {
      const room = lobby();
      if (!room || !playerId || playerId === user.id) return;
      const seat = room.seats.find((s) => s.id === playerId);
      if (!seat) return;
      room.seats = room.seats.filter((s) => s !== seat);
      if (!seat.bot) {
        room.kicked.push(playerId);
        for (const [sid, o] of inRoom(room)) if (o.user.id === playerId) io.sockets.sockets.get(sid)?.emit('sto:kicked');
      }
      broadcast(room);
    });

    socket.on('sto:start', () => {
      const room = lobby();
      if (!room) return;
      try {
        startSto(room);
      } catch (e) {
        return err((e as Error).message);
      }
      broadcast(room);
    });

    socket.on('sto:act', ({ move }: { move?: Move } = {}) => {
      const room = c.room;
      if (!room?.game || !move) return;
      if (!ok(c)) return err('Too many actions');
      try {
        room.game = act(room.game, user.id, move, Date.now(), rng);
      } catch (e) {
        if (e instanceof GameError) return err(e.message);
        console.error(e);
        return err('Something went wrong');
      }
      if (room.game.phase === 'over') room.status = 'finished';
      broadcast(room);
    });

    socket.on('sto:chat', ({ text }: { text?: string } = {}) => {
      const room = c.room;
      if (!room || typeof text !== 'string') return;
      const now = Date.now();
      if (now - c.lastChat < 800) return err('Slow down (1 message per second)');
      c.lastChat = now;
      const t = clean(text.trim().slice(0, 300));
      if (!t) return;
      const name = room.seats.find((s) => s.id === user.id)?.name ?? `${user.name} 👁`;
      const msg: StoChat = { id: (room.chat.at(-1)?.id ?? 0) + 1, from: user.id, name, text: t, time: now };
      room.chat.push(msg);
      if (room.chat.length > 300) room.chat.splice(0, room.chat.length - 300);
      toRoom(room, 'sto:chat', msg);
    });

    // After a game anyone at the table can bring everyone back to the lobby.
    socket.on('sto:again', () => {
      const room = c.room;
      if (!room || room.status !== 'finished' || !room.seats.some((s) => s.id === user.id)) return;
      room.status = 'lobby';
      room.game = null;
      for (const s of room.seats) s.ready = s.bot;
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

  // The dealer's clock: bots move, slow players are moved for, the next round is dealt.
  setInterval(() => {
    const now = Date.now();
    for (const room of stoRooms.values()) {
      try {
        const t = tidySto(room, now);
        if (t === 'removed') {
          toRoom(room, 'sto:closed');
          continue;
        }
        let changed = t === 'changed';
        if (room.game && room.status === 'playing') {
          const next = advance(room.game, now, rng);
          if (next) {
            room.game = next;
            if (next.phase === 'over') room.status = 'finished';
            changed = true;
          }
        }
        if (changed) broadcast(room);
      } catch (e) {
        console.error(`101 tick failed in room ${room.code}`, e);
      }
    }
  }, 300).unref();
}
