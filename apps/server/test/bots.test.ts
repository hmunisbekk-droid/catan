import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoAction, waitingOn } from '@hex/engine';
import { beforeAll, describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'hex-bots-'));
type Rooms = typeof import('../src/rooms');
let R: Rooms;
beforeAll(async () => {
  R = await import('../src/rooms');
});

function lobbyWithBots(bots: number) {
  const host = R.createGuest('Human');
  const room = R.createRoom(host);
  R.seatUser(room, host)!.ready = true;
  for (let i = 0; i < bots; i++) expect(R.addBot(room)).toBeNull();
  return { room, host };
}

describe('bots', () => {
  it('fill empty seats, ready and connected, with unique names and colors', () => {
    const { room } = lobbyWithBots(3);
    expect(room.seats).toHaveLength(4);
    const bots = room.seats.filter((s) => s.bot);
    expect(bots).toHaveLength(3);
    expect(bots.every((b) => b.ready && b.connected)).toBe(true);
    expect(new Set(room.seats.map((s) => s.name)).size).toBe(4);
    expect(new Set(room.seats.map((s) => s.color)).size).toBe(4);
    expect(R.addBot(room)).toBe('The room is full');
  });

  it('cannot be added once the game has started', () => {
    const { room } = lobbyWithBots(2);
    R.startGame(room);
    expect(R.addBot(room)).toBe('The game has already started');
  });

  it('play a whole game with one person', () => {
    const { room, host } = lobbyWithBots(3);
    R.startGame(room);
    let t = 0;
    for (let i = 0; i < 20_000 && room.status === 'playing'; i++) {
      const g = room.game!;
      if (waitingOn(g).includes(host.id)) {
        // The person makes the simplest legal move.
        const a = autoAction(g, Math.random)!;
        R.act(room, a.pid, a.action);
      } else {
        t += R.BOT_DELAY_MS;
        expect(R.botTick(room, t)).toBe(true);
      }
    }
    expect(room.status).toBe('finished');
    expect(room.game!.winner).not.toBeNull();
    expect(room.history.at(-1)!.players).toHaveLength(4);
  });

  it('wait between moves, and pause while no person is connected', () => {
    const { room, host } = lobbyWithBots(2);
    R.startGame(room);
    // Make a bot go first.
    const g = room.game!;
    const bot = room.seats.find((s) => s.bot)!;
    g.turn.active = bot.id;
    g.setup!.order = [bot.id, ...g.setup!.order.filter((id) => id !== bot.id)];
    expect(R.botTick(room, 10_000)).toBe(true);
    expect(R.botTick(room, 10_000 + R.BOT_DELAY_MS - 1)).toBe(false);
    R.markConnected(room, room.seats.find((s) => s.id === host.id)!, false, 10_000);
    expect(R.botTick(room, 99_000)).toBe(false);
  });

  it('do not vote on a disconnected player', () => {
    const { room, host } = lobbyWithBots(2);
    const other = R.createGuest('Other');
    R.seatUser(room, other)!.ready = true;
    R.startGame(room);
    R.markConnected(room, room.seats.find((s) => s.id === other.id)!, false, 0);
    R.settleVote(room, R.SEAT_HOLD_MS);
    expect(room.vote).toBeTruthy();
    expect(R.voters(room)).toEqual([host.id]);
  });
});
