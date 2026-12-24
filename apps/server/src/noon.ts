import { randomInt, randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { Noon } from '@hex/engine';
import { ready, userFromToken } from './rooms';

type Room = {
  code: string;
  host: string;
  seats: Noon.Seat[];
  revision: number;
  game: Noon.Match | null;
  clients: Map<Socket, string>;
  changed: number;
  due: number;
};
const rng = () => randomInt(0x100000000) / 0x100000000;
const delay = Math.max(100, Number(process.env.BOT_DELAY_MS) || 900);
const connected = (r: Room, id: string) => [...r.clients.values()].includes(id);
function publish(r: Room) {
  for (const [socket, me] of r.clients) {
    const table: Noon.Table = {
      code: r.code,
      me,
      host: r.host,
      seats: r.seats,
      revision: r.revision,
      online: [...new Set(r.clients.values())],
      game: r.game ? Noon.view(r.game, me) : null,
    };
    socket.emit('table', table);
  }
}
function changed(r: Room) {
  r.revision++;
  r.changed = Date.now();
  r.due = r.changed + (r.game && Noon.actor(r.game).bot ? delay : 90000);
  publish(r);
}
function available(r: Room) {
  const choices = Noon.cast.filter((c) => !r.seats.some((p) => p.hero === c.id));
  return choices[randomInt(choices.length)];
}
function addBot(r: Room) {
  const h = available(r);
  r.seats.push({ id: randomUUID(), name: h.name, bot: true, hero: h.id });
}

export function highNoon(io: Server) {
  const rooms = new Map<string, Room>();
  const ns = io.of('/high-noon');
  ns.use((_socket, next) => {
    void ready().then(() => next(), next);
  });
  ns.on('connection', (socket) => {
    const user = userFromToken(socket.handshake.auth.token);
    if (!user || !socket.connected) return socket.disconnect();
    const { id, name } = user;
    let room: Room | undefined;
    let recent = 0,
      since = Date.now();
    socket.on('command', (cmd, reply) => {
      if (typeof reply !== 'function' || !cmd || typeof cmd !== 'object') return;
      if (Date.now() - since > 1000) {
        recent = 0;
        since = Date.now();
      }
      if (++recent > 15) return reply('wait');
      if (!room) {
        if (cmd.type === 'join') room = rooms.get(cmd.code);
        else if (cmd.type === 'create' || cmd.type === 'solo') {
          let code: string;
          do
            code = randomInt(36 ** 5, 36 ** 6)
              .toString(36)
              .toUpperCase();
          while (rooms.has(code));
          room = {
            code,
            seats: [],
            host: id,
            revision: 0,
            game: null,
            clients: new Map(),
            changed: Date.now(),
            due: 0,
          };
          rooms.set(code, room);
        }
        if (!room) return reply('missing');
        const r = room;
        if (!r.seats.some((p) => p.id === id)) {
          if (r.game || r.seats.length >= 7) {
            room = undefined;
            return reply('full');
          }
          const h =
            Noon.cast.find((c) => c.id === cmd.hero && !r.seats.some((p) => p.hero === c.id)) ?? available(r);
          r.seats.push({ id, name, hero: h.id, bot: false });
          r.revision++;
        }
        if (!connected(r, r.host) && !r.clients.size) r.host = id;
        r.clients.set(socket, id);
        if (cmd.type === 'solo') {
          while (r.seats.length < 4) addBot(r);
          r.game = Noon.start(r.seats, rng);
          changed(r);
        } else publish(r);
        return reply(null);
      }
      const r = room;
      if (cmd.type === 'leave') {
        r.clients.delete(socket);
        room = undefined;
        if (r.host === id && !connected(r, id)) {
          r.host = r.seats.find((p) => connected(r, p.id))?.id ?? '';
        }
        if (!r.game || r.game.winner) {
          if (!r.game) r.seats = r.seats.filter((p) => p.id !== id);
          if (r.host === id) r.host = r.seats.find((p) => !p.bot && connected(r, p.id))?.id ?? '';
          for (const [client, who] of r.clients)
            if (who === id) {
              r.clients.delete(client);
              client.disconnect();
            }
          if (!r.host) rooms.delete(r.code);
        }
        changed(r);
        return reply(null);
      }
      if (cmd.revision !== r.revision) {
        publish(r);
        return reply('wait');
      }
      if (cmd.type === 'move' && r.game && !r.game.winner) {
        if (!Number.isInteger(cmd.index) || !Noon.moves(r.game, id)[cmd.index]) return reply('wait');
        r.game = Noon.advance(r.game, id, cmd.index, rng);
      } else if (cmd.type === 'again' && r.game?.winner && r.host === id) {
        r.game = null;
        r.seats = r.seats.filter((p) => p.bot || connected(r, p.id));
      } else if (
        !r.game &&
        cmd.type === 'hero' &&
        Noon.hero(cmd.hero) &&
        !r.seats.some((p) => p.hero === cmd.hero)
      ) {
        r.seats.find((p) => p.id === id)!.hero = cmd.hero;
      } else if (!r.game && r.host === id) {
        if (cmd.type === 'add' && r.seats.length < 7) addBot(r);
        else if (cmd.type === 'remove' && cmd.id !== id) {
          r.seats = r.seats.filter((p) => p.id !== cmd.id);
          for (const [client, who] of r.clients)
            if (who === cmd.id) {
              r.clients.delete(client);
              client.disconnect();
            }
        } else if (cmd.type === 'start' && r.seats.length >= 4) r.game = Noon.start(r.seats, rng);
        else return reply('wait');
      } else return reply('wait');
      changed(r);
      reply(null);
    });
    socket.on('disconnect', () => {
      if (!room) return;
      const r = room;
      r.clients.delete(socket);
      publish(r);
      setTimeout(() => {
        if (!connected(r, id) && r.host === id) {
          const next = r.seats.find((p) => connected(r, p.id));
          if (next) {
            r.host = next.id;
            publish(r);
          }
        }
      }, 10000).unref();
    });
  });
  setInterval(
    () => {
      const now = Date.now();
      for (const r of rooms.values()) {
        if (!r.clients.size) {
          if (now - r.changed > 7200000) rooms.delete(r.code);
          continue;
        }
        const s = r.game;
        if (!s || s.winner) continue;
        const p = Noon.actor(s);
        if (now < r.due && (connected(r, p.id) || p.bot || now - r.changed < 20000)) continue;
        r.game = Noon.advance(s, p.id, Noon.bot(s, rng), rng);
        changed(r);
      }
    },
    Math.min(delay, 250),
  ).unref();
}
