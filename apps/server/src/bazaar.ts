// Bazaar rooms: lobby, seats (people and bots), chat and the game. The server rolls the dice,
// keeps the fortune deck secret and plays for bots and for anyone whose time runs out.
//
// Kept apart from the other games' rooms; same guest logins. In memory only: a game lasts
// under an hour, and a restart ends it.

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
} from '@hex/bazaar';
import { clean, rooms as hexRooms, userFromToken, type User } from './rooms';
import { mafiaRooms } from './mafia';
import { stoRooms } from './sto';

export interface BazaarSeat {
  id: string;
  name: string;
  bot: boolean;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface BazaarChat {
  id: number;
  from: string;
  name: string;
  text: string;
  time: number;
}

export interface BazaarRoom {
  code: string;
  hostId: string;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  settings: Settings;
  seats: BazaarSeat[];
  kicked: string[];
  chat: BazaarChat[];
  game: State | null;
  createdAt: number;
  touchedAt: number;
}

export const bazaarRooms = new Map<string, BazaarRoom>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_CHARS[randomInt(CODE_CHARS.length)];
    if (!bazaarRooms.has(c) && !stoRooms.has(c) && !mafiaRooms.has(c) && !hexRooms.has(c)) return c;
  }
}

const rng = () => randomInt(2 ** 31) / 2 ** 31;
const BOT_NAMES = ['Bot Ada', 'Bot Bram', 'Bot Cleo', 'Bot Dex', 'Bot Esme', 'Bot Finn'];

export function createBazaarRoom(host: User, isPublic: boolean, now = Date.now()): BazaarRoom {
  const room: BazaarRoom = {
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
  bazaarRooms.set(room.code, room);
  return room;
}

export function seatBazaarUser(room: BazaarRoom, user: User): BazaarSeat | null {
  const seat = room.seats.find((s) => s.id === user.id);
  if (seat) return seat;
  if (room.status !== 'lobby' || room.seats.length >= MAX_PLAYERS || room.kicked.includes(user.id)) return null;
  let name = user.name;
  for (let i = 2; room.seats.some((s) => s.name === name); i++) name = `${user.name} ${i}`;
  const s: BazaarSeat = { id: user.id, name, bot: false, ready: false, connected: false, disconnectedAt: null };
  room.seats.push(s);
  return s;
}

export function addBazaarBot(room: BazaarRoom) {
  if (room.status !== 'lobby' || room.seats.length >= MAX_PLAYERS) return null;
  const name = BOT_NAMES.find((n) => !room.seats.some((s) => s.name === n)) ?? 'Bot';
  const s: BazaarSeat = { id: 'bot-' + randomUUID(), name, bot: true, ready: true, connected: true, disconnectedAt: null };
  room.seats.push(s);
  return s;
}

export function startBazaar(room: BazaarRoom, now = Date.now()) {
  if (room.status !== 'lobby') throw new Error('The game has already started');
  const n = room.seats.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new Error(`Bazaar needs ${MIN_PLAYERS}–${MAX_PLAYERS} players`);
  if (!room.seats.every((s) => s.ready)) throw new Error('Everyone must be ready');
  room.game = createGame(room.seats, room.settings, now, rng);
  room.status = 'playing';
}

export const BAZAAR_SEAT_MS = Number(process.env.LOBBY_SEAT_MS ?? 90_000);
const IDLE_MS = 2 * 3600_000;
const people = (room: BazaarRoom) => room.seats.filter((s) => !s.bot);

/** 'removed' when the room is gone, 'changed' when its seats changed. */
export function tidyBazaar(room: BazaarRoom, now = Date.now()): 'removed' | 'changed' | null {
  const here = people(room).some((s) => s.connected);
  // Nobody left but bots, or nobody back for hours: the room goes.
  if (!here && (now - room.touchedAt > IDLE_MS || (room.status !== 'lobby' && people(room).every((s) => now - (s.disconnectedAt ?? now) > 10 * 60_000)))) {
    bazaarRooms.delete(room.code);
    return 'removed';
  }
  if (room.status !== 'lobby') return null;
  if (!people(room).length) {
    if (now - room.createdAt < BAZAAR_SEAT_MS) return null;
    bazaarRooms.delete(room.code);
    return 'removed';
  }
  let changed = false;
  if (!room.seats.some((s) => s.id === room.hostId) && now - room.createdAt >= BAZAAR_SEAT_MS) {
    room.hostId = people(room)[0].id;
    changed = true;
  }
  const gone = room.seats.filter((s) => !s.bot && !s.connected && now - (s.disconnectedAt ?? now) >= BAZAAR_SEAT_MS);
  if (!gone.length) return changed ? 'changed' : null;
  room.seats = room.seats.filter((s) => !gone.includes(s));
  if (!people(room).length) {
    bazaarRooms.delete(room.code);
    return 'removed';
  }
  if (!room.seats.some((s) => s.id === room.hostId)) room.hostId = people(room)[0].id;
  return 'changed';
}

export function bazaarRoomInfo(room: BazaarRoom) {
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
  room: BazaarRoom | null;
  lastChat: number;
  bucket: { tokens: number; at: number };
}

export function attachBazaar(app: express.Express, io: Server) {
  const conns = new Map<string, Conn>();
  const auth = (req: express.Request) => userFromToken(req.headers.authorization?.replace(/^Bearer /, ''));

  app.post('/api/bazaar/rooms', (req, res) => {
    const u = auth(req);
    if (!u) return res.status(401).json({ error: 'Not signed in' });
    const room = createBazaarRoom(u, !!req.body?.isPublic);
    res.json({ code: room.code });
  });

  app.get('/api/bazaar/rooms', (_req, res) => {
    res.json(
      [...bazaarRooms.values()]
        .filter((r) => r.isPublic && r.status === 'lobby' && r.seats.length < MAX_PLAYERS && people(r).length > 0)
        .map((r) => ({ code: r.code, players: r.seats.length, host: r.seats.find((s) => s.id === r.hostId)?.name ?? '' })),
    );
  });

  app.get('/api/bazaar/rooms/:code', (req, res) => {
    const room = bazaarRooms.get(req.params.code.toUpperCase());
    if (!room) return res.status(404).json({ error: 'Room not found' });
    res.json(bazaarRoomInfo(room));
  });

  const inRoom = (room: BazaarRoom) => [...conns].filter(([, c]) => c.room === room);
  const toRoom = (room: BazaarRoom, event: string, payload?: unknown) => {
    for (const [sid] of inRoom(room)) io.sockets.sockets.get(sid)?.emit(event, payload);
  };

  function broadcast(room: BazaarRoom) {
    room.touchedAt = Date.now();
    const info = bazaarRoomInfo(room);
    for (const [sid, c] of inRoom(room)) {
      const sock = io.sockets.sockets.get(sid);
      if (!sock) continue;
      sock.emit('bz:room', info);
      sock.emit('bz:state', room.game ? viewFor(room.game, c.user.id) : null);
    }
  }

  function setConnected(room: BazaarRoom, userId: string) {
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
    const err = (message: string) => socket.emit('bz:error', { message });
    const lobby = () => {
      const r = c.room;
      if (!r || r.hostId !== user.id) return err('Only the host can do that'), null;
      if (r.status !== 'lobby') return err('The game has already started'), null;
      return r;
    };

    socket.on('bz:join', ({ code }: { code?: string } = {}) => {
      const room = bazaarRooms.get(String(code ?? '').toUpperCase());
      if (!room) return socket.emit('bz:notFound');
      c.room = room;
      const seat = seatBazaarUser(room, user);
      if (!seat && room.kicked.includes(user.id)) socket.emit('bz:kicked');
      setConnected(room, user.id);
      socket.emit('bz:chatHistory', room.chat.slice(-150));
      broadcast(room);
    });

    // The page waits for this answer before it disconnects, or the leave can be lost.
    socket.on('bz:leave', (done?: unknown) => {
      const ack = () => typeof done === 'function' && done();
      const room = c.room;
      if (!room) return ack();
      c.room = null;
      if (room.status === 'lobby') {
        room.seats = room.seats.filter((s) => s.id !== user.id);
        if (!people(room).length) {
          bazaarRooms.delete(room.code);
          toRoom(room, 'bz:closed');
          return ack();
        }
        if (room.hostId === user.id) room.hostId = people(room)[0].id;
      } else setConnected(room, user.id);
      broadcast(room);
      ack();
    });

    socket.on('bz:ready', ({ ready }: { ready?: boolean } = {}) => {
      const room = c.room;
      const seat = room?.status === 'lobby' && room.seats.find((s) => s.id === user.id);
      if (!room || !seat) return;
      seat.ready = !!ready;
      broadcast(room);
    });

    socket.on('bz:settings', (p: { settings?: unknown; isPublic?: boolean } = {}) => {
      const room = lobby();
      if (!room) return;
      if (p.settings !== undefined) {
        room.settings = cleanSettings(p.settings, room.settings);
        for (const s of room.seats) if (!s.bot) s.ready = false;
      }
      if (typeof p.isPublic === 'boolean') room.isPublic = p.isPublic;
      broadcast(room);
    });

    socket.on('bz:addBot', () => {
      const room = lobby();
      if (!room) return;
      if (!addBazaarBot(room)) return err('The table is full');
      broadcast(room);
    });

    socket.on('bz:kick', ({ playerId }: { playerId?: string } = {}) => {
      const room = lobby();
      if (!room || !playerId || playerId === user.id) return;
      const seat = room.seats.find((s) => s.id === playerId);
      if (!seat) return;
      room.seats = room.seats.filter((s) => s !== seat);
      if (!seat.bot) {
        room.kicked.push(playerId);
        for (const [sid, o] of inRoom(room)) if (o.user.id === playerId) io.sockets.sockets.get(sid)?.emit('bz:kicked');
      }
      broadcast(room);
    });

    socket.on('bz:start', () => {
      const room = lobby();
      if (!room) return;
      try {
        startBazaar(room);
      } catch (e) {
        return err((e as Error).message);
      }
      broadcast(room);
    });

    socket.on('bz:act', ({ move }: { move?: Move } = {}) => {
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

    socket.on('bz:chat', ({ text }: { text?: string } = {}) => {
      const room = c.room;
      if (!room || typeof text !== 'string') return;
      const now = Date.now();
      if (now - c.lastChat < 800) return err('Slow down (1 message per second)');
      c.lastChat = now;
      const t = clean(text.trim().slice(0, 300));
      if (!t) return;
      const name = room.seats.find((s) => s.id === user.id)?.name ?? `${user.name} 👁`;
      const msg: BazaarChat = { id: (room.chat.at(-1)?.id ?? 0) + 1, from: user.id, name, text: t, time: now };
      room.chat.push(msg);
      if (room.chat.length > 300) room.chat.splice(0, room.chat.length - 300);
      toRoom(room, 'bz:chat', msg);
    });

    // After a game anyone at the table can bring everyone back to the lobby.
    socket.on('bz:again', () => {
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

  // The market's clock: bots move and answer offers, slow players are moved on.
  setInterval(() => {
    const now = Date.now();
    for (const room of bazaarRooms.values()) {
      try {
        const t = tidyBazaar(room, now);
        if (t === 'removed') {
          toRoom(room, 'bz:closed');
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
        console.error(`bazaar tick failed in room ${room.code}`, e);
      }
    }
  }, 300).unref();
}
