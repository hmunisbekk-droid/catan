import { highNoon } from './noon';
import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { COLORS, EngineError, MODES, viewFor, type Action, type BotLevel, type Color } from '@hex/engine';
import {
  act,
  addBot,
  setBotLevel,
  botTick,
  castVote,
  BOT_DELAY_MS,
  clean,
  createGuest,
  createRoom,
  leaveRoom,
  load,
  prune,
  tidyLobby,
  ready,
  saveFinal,
  markConnected,
  roomInfo,
  rooms,
  sanitizeSettings,
  save,
  seatUser,
  settleVote,
  startGame,
  tick,
  userFromToken,
  users,
  validName,
  type Room,
  type User,
  type VoteChoice,
} from './rooms';
import { remote } from './store';
import { attachMafia } from './mafia';
import { attachSto } from './sto';
import { attachBazaar } from './bazaar';


const app = express();
app.use(express.json({ limit: '32kb' }));
// During an update the new server waits briefly for the old one's last save (see rooms.ts).
app.use('/api', (req, _res, next) => {
  if (req.path === '/health') return next();
  ready().then(() => next(), next);
});
const http = createServer(app);
const io = new Server(http, {
  cors: { origin: true },
  // Every move sends the whole game view to every player; compressed it is several times smaller.
  perMessageDeflate: { threshold: 1024 },
});

highNoon(io);

const auth = (req: express.Request) => userFromToken(req.headers.authorization?.replace(/^Bearer /, ''));

// ------------------------------------------------------------------ REST

app.post('/api/guest', (req, res) => {
  const name = validName(req.body?.name);
  if (!name) return res.status(400).json({ error: 'Nickname must be 3–16 characters (no profanity).' });
  const u = createGuest(name);
  res.json({ token: u.token, id: u.id, name: u.name });
});

app.get('/api/me', (req, res) => {
  const u = auth(req);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  res.json({ id: u.id, name: u.name });
});

app.get('/api/modes', (_req, res) => res.json(MODES));

app.post('/api/rooms', (req, res) => {
  const u = auth(req);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  const room = createRoom(u, req.body?.settings, !!req.body?.isPublic);
  res.json({ code: room.code, link: `/room/${room.code}` });
});

/** For the host's health check: the server is up and serving. */
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) });
});

app.get('/api/rooms', (req, res) => {
  const mode = req.query.mode;
  const list = [...rooms.values()]
    .filter((r) => r.isPublic && r.status === 'lobby' && r.seats.length < 4 && (!mode || r.settings.mode === mode))
    .map((r) => ({ code: r.code, mode: r.settings.mode, players: r.seats.length, host: r.seats.find((s) => s.id === r.hostId)?.name ?? '' }));
  res.json(list);
});

app.get('/api/rooms/:code', (req, res) => {
  const room = rooms.get(req.params.code.toUpperCase());
  if (!room) return res.status(404).json({ error: 'Room not found' });
  res.json(roomInfo(room));
});

app.post('/api/quickmatch', (req, res) => {
  const u = auth(req);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  const mode = MODES.find((m) => m.id === req.body?.mode)?.id ?? 'base';
  const open = [...rooms.values()]
    .filter((r) => r.isPublic && r.status === 'lobby' && r.seats.length < 4 && r.settings.mode === mode && !r.kicked.includes(u.id))
    .sort((a, b) => b.seats.length - a.seats.length)[0];
  const room = open ?? createRoom(u, { mode }, true);
  res.json({ code: room.code, link: `/room/${room.code}` });
});

app.get('/api/users/me/games', (req, res) => {
  const u = auth(req);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  const games = [...rooms.values()].flatMap((r) =>
    r.history.filter((h) => h.players.some((p) => p.id === u.id)).map((h) => ({ ...h, room: r.code })),
  );
  res.json(games.sort((a, b) => b.endedAt - a.endedAt));
});

// Minimal admin API (FR-9), enabled only when ADMIN_TOKEN is set.
const ADMIN = process.env.ADMIN_TOKEN;
app.get('/api/admin/rooms', (req, res) => {
  if (!ADMIN || req.headers.authorization !== `Bearer ${ADMIN}`) return res.status(403).end();
  res.json([...rooms.values()].map((r) => ({ ...roomInfo(r), version: r.game?.version ?? null })));
});
app.post('/api/admin/rooms/:code/close', (req, res) => {
  if (!ADMIN || req.headers.authorization !== `Bearer ${ADMIN}`) return res.status(403).end();
  const room = rooms.get(req.params.code);
  if (!room) return res.status(404).end();
  io.to(room.code).emit('room:closed');
  rooms.delete(room.code);
  save();
  res.json({ ok: true });
});

// Mafia: its own rooms and events (see mafia.ts).
attachMafia(app, io);
// 101: its own rooms and events (see sto.ts).
attachSto(app, io);
// Bazaar: its own rooms and events (see bazaar.ts).
attachBazaar(app, io);

// Static client in production.
const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '../../web/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|socket\.io).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

// ------------------------------------------------------------------ sockets

interface Conn {
  user: User;
  room: Room | null;
  spectator: boolean;
  lastChat: number;
  bucket: { tokens: number; at: number };
}

const conns = new Map<string, Conn>();

function broadcast(room: Room) {
  const info = roomInfo(room);
  for (const [sid, c] of conns) {
    if (c.room?.code !== room.code) continue;
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    sock.emit('room:state', info);
    if (room.game) {
      const seated = !c.spectator && room.game.players.some((p) => p.id === c.user.id);
      sock.emit('game:state', viewFor(room.game, seated ? c.user.id : null));
    }
  }
}

function setConnected(room: Room, userId: string, connected: boolean) {
  const seat = room.seats.find((s) => s.id === userId);
  if (!seat) return;
  const stillThere = [...conns.values()].some((c) => c.room?.code === room.code && c.user.id === userId && !c.spectator);
  const now = connected || stillThere;
  if (!markConnected(room, seat, now)) return;
  io.to(room.code).emit('player:connection', { playerId: userId, connected: now });
}

function rateOk(c: Conn) {
  const now = Date.now();
  c.bucket.tokens = Math.min(20, c.bucket.tokens + ((now - c.bucket.at) / 1000) * 20);
  c.bucket.at = now;
  if (c.bucket.tokens < 1) return false;
  c.bucket.tokens--;
  return true;
}

io.use((_socket, next) => {
  ready().then(() => next(), () => next());
});

io.on('connection', (socket: Socket) => {
  const user = userFromToken(socket.handshake.auth?.token);
  if (!user) {
    socket.emit('auth:error');
    socket.disconnect();
    return;
  }
  const c: Conn = { user, room: null, spectator: false, lastChat: 0, bucket: { tokens: 20, at: Date.now() } };
  conns.set(socket.id, c);

  const err = (code: string, message: string) => socket.emit('game:error', { code, message });
  const hostOnly = () => {
    if (!c.room || c.room.hostId !== user.id) {
      err('INVALID', 'Only the host can do that');
      return false;
    }
    return true;
  };
  const lobbyOnly = () => {
    if (!c.room || c.room.status !== 'lobby') {
      err('INVALID', 'The game has already started');
      return false;
    }
    return true;
  };

  socket.on('room:join', ({ code, spectate }: { code: string; spectate?: boolean }) => {
    const room = rooms.get(String(code ?? '').toUpperCase());
    if (!room) return socket.emit('room:notFound');
    if (c.room) socket.leave(c.room.code);
    c.room = room;
    socket.join(room.code);
    const seat = spectate ? room.seats.find((s) => s.id === user.id) : seatUser(room, user);
    c.spectator = !seat;
    if (room.kicked.includes(user.id) && !seat) socket.emit('room:kicked');
    if (seat) setConnected(room, user.id, true);
    socket.emit('chat:history', room.chat.slice(-100));
    save();
    broadcast(room);
  });

  // The page waits for this answer before it disconnects, or the leave can be lost.
  socket.on('room:leave', (done?: unknown) => {
    const ack = () => typeof done === 'function' && done();
    const room = c.room;
    if (!room) return ack();
    socket.leave(room.code);
    c.room = null;
    if (leaveRoom(room, user.id)) {
      // The last person left: the lobby is gone. Anyone still watching is told.
      io.to(room.code).emit('room:closed');
      save();
      return ack();
    }
    setConnected(room, user.id, false);
    save();
    broadcast(room);
    ack();
  });

  socket.on('room:setColor', ({ color }: { color: Color }) => {
    if (!lobbyOnly()) return;
    const room = c.room!;
    const seat = room.seats.find((s) => s.id === user.id);
    if (!seat || !COLORS.includes(color) || room.seats.some((s) => s.color === color && s.id !== user.id)) return;
    seat.color = color;
    seat.ready = false;
    save();
    broadcast(room);
  });

  socket.on('room:ready', ({ ready }: { ready: boolean }) => {
    if (!lobbyOnly()) return;
    const seat = c.room!.seats.find((s) => s.id === user.id);
    if (!seat) return;
    seat.ready = !!ready;
    save();
    broadcast(c.room!);
  });

  socket.on('room:updateSettings', ({ settings, isPublic }: { settings?: object; isPublic?: boolean }) => {
    if (!lobbyOnly() || !hostOnly()) return;
    const room = c.room!;
    room.settings = sanitizeSettings(settings, room.settings);
    if (typeof isPublic === 'boolean') room.isPublic = isPublic;
    for (const s of room.seats) s.ready = !!s.bot;
    save();
    broadcast(room);
  });

  socket.on('room:addBot', (payload?: { level?: BotLevel }) => {
    if (!lobbyOnly() || !hostOnly()) return;
    const problem = addBot(c.room!, payload?.level);
    if (problem) return err('INVALID', problem);
    broadcast(c.room!);
  });

  socket.on('room:botLevel', ({ playerId, level }: { playerId: string; level: BotLevel }) => {
    if (!lobbyOnly() || !hostOnly()) return;
    const problem = setBotLevel(c.room!, playerId, level);
    if (problem) return err('INVALID', problem);
    broadcast(c.room!);
  });

  socket.on('room:kick', ({ playerId }: { playerId: string }) => {
    if (!lobbyOnly() || !hostOnly() || playerId === user.id) return;
    const room = c.room!;
    const bot = room.seats.find((s) => s.id === playerId)?.bot;
    room.seats = room.seats.filter((s) => s.id !== playerId);
    if (!bot) room.kicked.push(playerId);
    for (const [sid, other] of conns) {
      if (other.room?.code === room.code && other.user.id === playerId) {
        other.spectator = true;
        io.sockets.sockets.get(sid)?.emit('room:kicked');
      }
    }
    save();
    broadcast(room);
  });

  socket.on('room:start', () => {
    if (!lobbyOnly() || !hostOnly()) return;
    try {
      startGame(c.room!);
    } catch (e) {
      return err('INVALID', (e as Error).message);
    }
    save();
    broadcast(c.room!);
  });

  // Any player at the table may bring everyone back to the lobby for another match.
  socket.on('room:playAgain', () => {
    const room = c.room;
    if (!room || room.status !== 'finished') return;
    if (c.spectator || !room.seats.some((s) => s.id === user.id)) return err('INVALID', 'Only players can start a new match');
    room.status = 'lobby';
    room.game = null;
    for (const s of room.seats) s.ready = !!s.bot;
    save();
    broadcast(room);
  });

  socket.on('game:action', ({ version, action }: { version: number; action: Action }) => {
    const room = c.room;
    if (!room?.game || c.spectator) return err('INVALID', 'You are not playing in this room');
    if (!rateOk(c)) return err('INVALID', 'Too many actions');
    if (version !== room.game.version) {
      err('STALE_VERSION', 'The game moved on — resyncing.');
      return socket.emit('game:state', viewFor(room.game, user.id));
    }
    try {
      act(room, user.id, action);
    } catch (e) {
      if (e instanceof EngineError) return err(e.code, e.message);
      console.error(e);
      return err('INVALID', 'Something went wrong');
    }
    broadcast(room);
  });

  socket.on('vote:cast', ({ choice }: { choice: VoteChoice }) => {
    const room = c.room;
    if (!room || c.spectator) return err('INVALID', 'You are not playing in this room');
    const problem = castVote(room, user.id, choice);
    if (problem) return err('INVALID', problem);
    broadcast(room);
  });

  socket.on('chat:send', ({ text, emote }: { text: string; emote?: boolean }) => {
    const room = c.room;
    if (!room || typeof text !== 'string') return;
    const now = Date.now();
    if (now - c.lastChat < 1000) return err('INVALID', 'Slow down (1 message per second)');
    c.lastChat = now;
    const t = clean(text.trim().slice(0, 200));
    if (!t) return;
    const seat = room.seats.find((s) => s.id === user.id);
    const msg = { id: room.chat.length + 1, from: user.id, name: seat?.name ?? `${user.name} (spectator)`, text: t, time: now, emote: !!emote };
    room.chat.push(msg);
    if (room.chat.length > 300) room.chat.splice(0, room.chat.length - 300);
    io.to(room.code).emit('chat:message', msg);
    save();
  });

  socket.on('disconnect', () => {
    conns.delete(socket.id);
    if (c.room) {
      setConnected(c.room, user.id, false);
      broadcast(c.room);
    }
  });
});

setInterval(() => {
  for (const room of rooms.values()) {
    try {
      const tidied = tidyLobby(room);
      if (tidied === 'removed') {
        io.to(room.code).emit('room:closed');
        save();
        continue;
      }
      if (tidied === 'changed') {
        save();
        broadcast(room);
      }
      if (room.status !== 'playing') continue;
      const voted = settleVote(room);
      if (voted) save();
      if (tick(room) || voted) broadcast(room);
    } catch (e) {
      // One broken game must never take the server down.
      console.error(`tick failed in room ${room.code}`, e);
    }
  }
}, 1000);

// Bots move on their own, faster loop.
setInterval(() => {
  for (const room of rooms.values()) {
    try {
      if (botTick(room)) broadcast(room);
    } catch (e) {
      console.error(`bot failed in room ${room.code}`, e);
    }
  }
}, Math.max(20, Math.min(250, BOT_DELAY_MS / 2)));

// Forget rooms nobody has used for days.
setInterval(() => prune(), 3600_000).unref();

// Saved games: from the database or a file. Rooms taken over later from a server that was
// still running during an update are re-sent to anyone already looking at them.
await load((codes) => {
  for (const code of codes) {
    const room = rooms.get(code);
    if (room) broadcast(room);
  }
});

const portArg = process.argv.indexOf('--port');
const PORT = Number(portArg > 0 ? process.argv[portArg + 1] : (process.env.PORT ?? 3001));
http.listen(PORT, () => console.log(`Catan server on http://localhost:${PORT}`));

// The host stops the server for an update, a restart or to sleep. Save the final state at
// once, and tell players whether their game will be waiting when they reconnect (it is lost
// only when there is nowhere to save it).
process.once('SIGTERM', async () => {
  console.log('Stopping: saving games and telling players.');
  io.emit('server:restarting', { kept: remote || !!process.env.DATA_DIR });
  setTimeout(() => process.exit(0), 10_000).unref();
  await saveFinal();
  process.exit(0);
});

// Render's free plan stops the server after ~15 minutes without visitors. Visiting the
// public address through Render's front door every 10 minutes counts as a visitor, so the
// game stays awake. PUBLIC_URL is the custom domain; RENDER_EXTERNAL_URL (set by Render) is
// the onrender.com address, which stops answering once that subdomain is switched off.
// Nothing happens locally.
const SELF_URL = process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL;
if (SELF_URL) {
  setInterval(() => {
    fetch(`${SELF_URL}/api/health`).catch((e) => console.warn('keep-awake visit failed', e));
  }, 10 * 60_000).unref();
}
