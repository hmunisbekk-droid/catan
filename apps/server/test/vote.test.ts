import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

// rooms.ts reads DATA_DIR when it loads, so set it before importing.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'hex-vote-'));
type Rooms = typeof import('../src/rooms');
let R: Rooms;
beforeAll(async () => {
  R = await import('../src/rooms');
});

const MIN = 60_000;

/** A running 3- or 4-player game whose first seat disconnected at t=0. */
function setup(players = 3) {
  const users = Array.from({ length: players }, (_, i) => R.createGuest(`Player${i + 1}`));
  const room = R.createRoom(users[0]);
  for (const u of users) R.seatUser(room, u)!.ready = true;
  R.startGame(room);
  const [gone, ...here] = room.seats;
  R.markConnected(room, gone, false, 0);
  return { room, gone, here };
}

describe('disconnect vote (FR-6.2)', () => {
  it('opens after the seat has been held for 5 minutes', () => {
    const { room, gone } = setup();
    expect(R.settleVote(room, 5 * MIN - 1)).toBe(false);
    expect(room.vote).toBeFalsy();
    expect(R.settleVote(room, 5 * MIN)).toBe(true);
    expect(room.vote?.target).toBe(gone.id);
    expect(room.game!.log.at(-1)!.text).toContain('has been away for 5 minutes');
    expect(room.vote?.holdMs).toBe(5 * MIN);
    expect(R.duration(60_000)).toBe('1 minute');
    expect(R.duration(4000)).toBe('4 seconds');
  });

  it('ends the game with no winner when more than half vote to end', () => {
    const { room, here } = setup(4);
    R.settleVote(room, 5 * MIN);
    expect(R.castVote(room, here[0].id, 'end', 5 * MIN + 1)).toBeNull();
    expect(room.status).toBe('playing'); // 1 of 3 is not a majority
    expect(R.castVote(room, here[1].id, 'end', 5 * MIN + 1)).toBeNull();
    expect(room.status).toBe('finished');
    expect(room.game!.phase).toBe('ended');
    expect(room.game!.winner).toBeNull();
    expect(room.history.at(-1)!.winner).toBeNull();
    expect(room.vote).toBeNull();
  });

  it('waits on a tie, and the seat is held 5 more minutes', () => {
    const { room, gone, here } = setup(3);
    R.settleVote(room, 5 * MIN);
    R.castVote(room, here[0].id, 'end', 5 * MIN + 1);
    expect(room.vote).toBeTruthy();
    R.castVote(room, here[1].id, 'wait', 5 * MIN + 1); // 1–1 of 2 voters: a tie waits
    expect(room.vote).toBeNull();
    expect(room.status).toBe('playing');
    const held = gone.holdUntil!;
    expect(R.settleVote(room, held - 1)).toBe(false);
    expect(R.settleVote(room, held)).toBe(true);
    expect(room.vote?.target).toBe(gone.id);
  });

  it('counts silence as waiting when the vote runs out', () => {
    const { room } = setup();
    R.settleVote(room, 5 * MIN);
    const ends = room.vote!.endsAt;
    expect(R.settleVote(room, ends - 1)).toBe(false);
    expect(R.settleVote(room, ends)).toBe(true);
    expect(room.vote).toBeNull();
    expect(room.status).toBe('playing');
    expect(room.game!.log.at(-1)!.text).toContain('will wait');
  });

  it('is cancelled when the player comes back, and their next absence starts fresh', () => {
    const { room, gone } = setup();
    R.settleVote(room, 5 * MIN);
    R.markConnected(room, gone, true, 5 * MIN + 10);
    expect(room.vote).toBeNull();
    expect(room.game!.log.at(-1)!.text).toContain('is back');
    R.markConnected(room, gone, false, 6 * MIN);
    expect(R.settleVote(room, 10 * MIN)).toBe(false);
    expect(R.settleVote(room, 11 * MIN)).toBe(true);
  });

  it('only lets connected players other than the absent one vote', () => {
    const { room, gone, here } = setup();
    const watcher = R.createGuest('Watcher');
    expect(R.castVote(room, here[0].id, 'end', 5 * MIN + 1)).toBe('There is no vote right now');
    R.settleVote(room, 5 * MIN);
    expect(R.castVote(room, gone.id, 'wait', 5 * MIN + 1)).toBe('You cannot vote in this room');
    expect(R.castVote(room, watcher.id, 'end', 5 * MIN + 1)).toBe('You cannot vote in this room');
    expect(R.castVote(room, here[0].id, 'maybe' as never, 5 * MIN + 1)).toBe('Invalid choice');
  });

  it('does not open a vote when nobody is left to vote', () => {
    const { room, here } = setup();
    for (const s of here) R.markConnected(room, s, false, 0);
    expect(R.settleVote(room, 60 * MIN)).toBe(false);
    expect(room.vote).toBeFalsy();
  });
});
