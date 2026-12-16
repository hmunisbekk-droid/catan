import { createServer, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

// A tiny stand-in for Upstash's REST API: POST ["HSET", key, field, value, ...] and friends.
const hash = new Map<string, string>();
let old: string | null = null; // a save in the format used before December 2026
let down = false;
let bytes = 0;
let server: Server;
/** Every write: the stopped mark, the rooms sent, and all rooms held afterwards. */
const writes: { stoppedAt: number | null; sent: string[]; codes: string[] }[] = [];
const held = () => [...hash.keys()].filter((k) => k !== '#meta');

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const [cmd, , ...args] = JSON.parse(body) as string[];
      res.setHeader('Content-Type', 'application/json');
      if (down) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: 'ERR max requests limit exceeded' }));
      }
      let result: unknown = 'OK';
      if (cmd === 'HSET') {
        bytes += body.length;
        const sent: string[] = [];
        for (let i = 0; i < args.length; i += 2) {
          hash.set(args[i], args[i + 1]);
          if (args[i] !== '#meta') sent.push(args[i]);
        }
        writes.push({ stoppedAt: JSON.parse(hash.get('#meta')!).stoppedAt, sent, codes: held() });
      } else if (cmd === 'HDEL') for (const f of args) hash.delete(f);
      else if (cmd === 'HGETALL') result = [...hash].flat();
      else if (cmd === 'HGET') result = hash.get(args[0]) ?? null;
      else if (cmd === 'GET') result = old;
      res.end(JSON.stringify({ result }));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${port}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test';
  process.env.SAVE_EVERY_MS = '200';
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'hex-store-'));
});
afterAll(() => server.close());

type Rooms = typeof import('../src/rooms');
const fresh = async (): Promise<Rooms> => {
  vi.resetModules();
  return import('../src/rooms');
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let running: Rooms; // the server that owns the games after the first test

it('an update hands every game, even the latest moves, to the new server', async () => {
  // The old server runs and saves a room.
  const old = await fresh();
  await old.load();
  const host = old.createGuest('Host');
  const first = old.createRoom(host, {}, false);
  old.save();
  await wait(400);
  expect(writes.at(-1)).toMatchObject({ stoppedAt: null, codes: [first.code] });

  // The new server starts while the old one still runs: it loads, but must not save yet.
  const next = await fresh();
  const changed: string[][] = [];
  await next.load((codes) => changed.push(codes));
  expect(next.rooms.has(first.code)).toBe(true);
  const local = next.createRoom(next.createGuest('Early'), {}, false); // someone joins the new one early
  next.save();
  await wait(400);
  expect(writes.at(-1)?.codes).toEqual([first.code]); // the new server wrote nothing yet

  // The old server gets another room, then is stopped and writes its last state.
  const late = old.createRoom(host, {}, false);
  await old.saveFinal();
  expect(writes.at(-1)).toMatchObject({ stoppedAt: expect.any(Number), codes: [first.code, late.code] });
  old.save(); // a stopped server saves nothing more
  await wait(400);
  expect(writes.at(-1)?.stoppedAt).not.toBeNull();

  // The new server takes over: it has the late room, keeps its own, and now saves.
  await next.ready(5000);
  expect(next.rooms.has(late.code)).toBe(true);
  expect(next.rooms.has(local.code)).toBe(true);
  expect(changed).toEqual([[first.code, late.code]]);
  await wait(400);
  expect(writes.at(-1)).toMatchObject({ stoppedAt: null });
  expect(writes.at(-1)?.codes.sort()).toEqual([first.code, late.code, local.code].sort());
  running = next;
}, 30_000);

it('after a clean stop (sleep), the next server owns the games at once', async () => {
  await running.saveFinal(); // Render puts the server to sleep
  const s = await fresh();
  await s.load();
  const t0 = Date.now();
  await s.ready();
  expect(Date.now() - t0).toBeLessThan(50);
  expect(s.rooms.size).toBe(3);
});

it('forgets rooms nobody has used for three days', async () => {
  const s = await fresh();
  await s.load();
  const room = [...s.rooms.values()][0];
  expect(s.prune(Date.now() + 4 * 24 * 3600_000)).toBe(3);
  expect(s.rooms.has(room.code)).toBe(false);
  await wait(400);
  expect(held()).toEqual([]); // gone from the database too
  await s.saveFinal();
});

/** A game of three that has been saved. */
async function savedGame() {
  const s = await fresh();
  await s.load();
  const users = ['Alice', 'Bobby', 'Carol'].map(s.createGuest);
  const room = s.createRoom(users[0]);
  for (const u of users) s.seatUser(room, u)!.ready = true;
  s.startGame(room);
  const idle = s.createRoom(users[0]);
  await wait(400);
  return { s, room, idle };
}

it('sends only the rooms that changed, and nothing when nothing did', async () => {
  const { s, room, idle } = await savedGame();
  expect(held().sort()).toEqual([room.code, idle.code].sort());
  const n = writes.length;
  s.save();
  await wait(400);
  expect(writes.length).toBe(n);
  room.waitSince++;
  bytes = 0;
  s.save();
  await wait(400);
  expect(writes.at(-1)!.sent).toEqual([room.code]);
  expect(bytes).toBeLessThan(JSON.stringify(room).length / 2); // compressed
  await s.saveFinal();
});

it('saves what it missed once the database answers again', async () => {
  const { s, room } = await savedGame();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  down = true;
  room.isPublic = true;
  s.save();
  await wait(400);
  down = false;
  const n = writes.length;
  s.save();
  await wait(300);
  expect(writes.length).toBe(n); // backs off after a refusal
  await wait(300);
  expect(writes.at(-1)!.sent).toEqual([room.code]);
  await s.saveFinal();
});

it('reads games saved in the old format', async () => {
  const { s, room } = await savedGame();
  await s.saveFinal();
  old = JSON.stringify({ savedAt: 1, stoppedAt: 1, rooms: [room] });
  hash.clear();
  const next = await fresh();
  await next.load();
  expect([...next.rooms.keys()]).toEqual([room.code]);
  await wait(400);
  expect(held()).toEqual([room.code]); // now in the new format
});
