import { createServer, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

// A tiny stand-in for Upstash's REST API: POST ["GET", key] or ["SET", key, value].
const db = new Map<string, string>();
let server: Server;
const writes: { stoppedAt: number | null; codes: string[] }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const [cmd, key, value] = JSON.parse(body) as string[];
      if (cmd === 'SET') {
        db.set(key, value);
        const v = JSON.parse(value);
        writes.push({ stoppedAt: v.stoppedAt, codes: v.rooms.map((r: { code: string }) => r.code) });
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ result: cmd === 'GET' ? (db.get(key) ?? null) : 'OK' }));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${port}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test';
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
  await wait(2300);
  expect(writes.at(-1)).toMatchObject({ stoppedAt: null, codes: [first.code] });

  // The new server starts while the old one still runs: it loads, but must not save yet.
  const next = await fresh();
  const changed: string[][] = [];
  await next.load((codes) => changed.push(codes));
  expect(next.rooms.has(first.code)).toBe(true);
  const local = next.createRoom(next.createGuest('Early'), {}, false); // someone joins the new one early
  next.save();
  await wait(2300);
  expect(writes.at(-1)?.codes).toEqual([first.code]); // the new server wrote nothing yet

  // The old server gets another room, then is stopped and writes its last state.
  const late = old.createRoom(host, {}, false);
  await old.saveFinal();
  expect(writes.at(-1)).toMatchObject({ stoppedAt: expect.any(Number), codes: [first.code, late.code] });
  old.save(); // a stopped server saves nothing more
  await wait(2300);
  expect(writes.at(-1)?.stoppedAt).not.toBeNull();

  // The new server takes over: it has the late room, keeps its own, and now saves.
  await next.ready(5000);
  expect(next.rooms.has(late.code)).toBe(true);
  expect(next.rooms.has(local.code)).toBe(true);
  expect(changed).toEqual([[first.code, late.code]]);
  await wait(2300);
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
});
