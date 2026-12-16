import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'hex-pause-'));
let R: typeof import('../src/rooms');
beforeAll(async () => {
  R = await import('../src/rooms');
  vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
});
afterAll(() => vi.useRealTimers());

const MIN = 60_000;
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

it('a game everyone left is paused, and goes on where it stopped', () => {
  const users = ['Alice', 'Bobby', 'Carol'].map(R.createGuest);
  const room = R.createRoom(users[0]);
  for (const u of users) {
    const seat = R.seatUser(room, u)!;
    seat.ready = true;
    R.markConnected(room, seat, true);
  }
  R.startGame(room);
  const active = room.seats.find((s) => s.id === room.game!.setup!.order[0])!;
  const [back, other] = room.seats.filter((s) => s !== active);

  R.markConnected(room, active, false);
  later(30_000);
  for (const s of [back, other]) R.markConnected(room, s, false);

  // Two days alone: no automatic moves, no vote.
  const version = room.game!.version;
  for (let h = 0; h < 48; h++) {
    later(60 * MIN);
    expect(R.tick(room)).toBe(false);
    expect(R.settleVote(room)).toBe(false);
  }
  expect(room.game!.version).toBe(version);

  // One returns: the absent player still has the 30 s (and the held seat) left from before.
  R.markConnected(room, back, true);
  expect(R.tick(room)).toBe(false);
  expect(R.settleVote(room)).toBe(false);
  later(31_000);
  expect(R.tick(room)).toBe(true);
  later(4 * MIN); // away 5 minutes in all, the pause not counted
  expect(R.settleVote(room)).toBe(true);
  expect(room.vote?.target).toBe(active.id);
});
