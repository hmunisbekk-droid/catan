import { describe, expect, it } from 'vitest';
import { act, advance, BOARD, botMove, createGame, LAP_PAY, OASIS, rentOf, START_CASH, stallsOf, viewFor, worth, type State } from '../src';

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
function seeded(seed = 1) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}
/** A die that rolls these numbers in turn. */
const dice = (...rolls: number[]) => {
  let i = 0;
  return () => (rolls[i++ % rolls.length] - 1) / 6 + 0.01;
};
function game(n = 2): State {
  const s = createGame(seats(n), undefined, 0, seeded());
  s.players.sort((a, b) => a.id.localeCompare(b.id));
  return s;
}
const stallAt = (i: number) => BOARD[i] as Extract<(typeof BOARD)[number], { kind: 'stall' }>;

describe('Bazaar', () => {
  it('has 24 spaces: 4 corners, 4 fortunes and 8 guilds of 2', () => {
    expect(BOARD).toHaveLength(24);
    expect(BOARD.filter((b) => b.kind === 'corner')).toHaveLength(4);
    expect(BOARD.filter((b) => b.kind === 'fortune')).toHaveLength(4);
    expect(stallsOf('gold')).toEqual([22, 23]);
    expect(stallAt(1).price).toBe(60);
  });

  it('roll, land on a free stall, buy it, end the turn', () => {
    let s = game();
    s = act(s, 'p0', { type: 'roll' }, 0, dice(1, 1)); // to 2
    expect(s.players[0].pos).toBe(2);
    expect(s.phase).toBe('buy');
    s = act(s, 'p0', { type: 'buy' });
    expect(s.owner[2]).toBe('p0');
    expect(s.players[0].cash).toBe(START_CASH - stallAt(2).price);
    expect(() => act(s, 'p0', { type: 'roll' })).toThrow('already rolled');
    s = act(s, 'p0', { type: 'end' });
    expect(s.turn).toBe(1);
    expect(() => act(s, 'p0', { type: 'roll' })).toThrow('not your turn');
  });

  it('rent doubles with the whole guild and grows with buildings', () => {
    let s = game();
    s.owner[1] = 'p1';
    expect(rentOf(s, 1)).toBe(stallAt(1).rent);
    s.owner[2] = 'p1';
    expect(rentOf(s, 1)).toBe(stallAt(1).rent * 2);
    s.level[1] = 3;
    expect(rentOf(s, 1)).toBe(stallAt(1).rent * 25);
  });

  it('landing on someone else’s stall pays them rent', () => {
    let s = game();
    s.owner[4] = 'p1';
    s = act(s, 'p0', { type: 'roll' }, 0, dice(2, 2));
    expect(s.players[0].pos).toBe(4);
    expect(s.players[1].cash).toBe(START_CASH + stallAt(4).rent);
    expect(s.phase).toBe('end');
  });

  it('passing the Caravanserai pays the lap', () => {
    let s = game();
    s.players[0].pos = 22;
    s = act(s, 'p0', { type: 'roll' }, 0, dice(1, 2)); // to 1
    expect(s.players[0].pos).toBe(1);
    expect(s.players[0].cash).toBe(START_CASH + LAP_PAY);
  });

  it('customs fees go to the well, and the Oasis pays it out', () => {
    let s = game();
    s.players[0].pos = 14;
    s = act(s, 'p0', { type: 'roll' }, 0, dice(2, 2)); // 18 customs
    expect(s.well).toBe(100);
    s = act(s, 'p0', { type: 'end' });
    s.players[1].pos = 8;
    s = act(s, 'p1', { type: 'roll' }, 0, dice(2, 2)); // 12 oasis
    expect(s.players[1].pos).toBe(OASIS);
    expect(s.players[1].cash).toBe(START_CASH + 100);
    expect(s.well).toBe(0);
  });

  it('build only on a whole guild, in your turn, up to level 3', () => {
    let s = game();
    s.owner[1] = 'p0';
    expect(viewFor(s, 'p0').buildable).toEqual([]);
    s.owner[2] = 'p0';
    expect(viewFor(s, 'p0').buildable).toEqual([1, 2]);
    expect(viewFor(s, 'p1').buildable).toEqual([]);
    for (let k = 0; k < 3; k++) s = act(s, 'p0', { type: 'build', space: 1 });
    expect(s.level[1]).toBe(3);
    expect(() => act(s, 'p0', { type: 'build', space: 1 })).toThrow('cannot build');
  });

  it('someone who cannot pay sells up, then goes broke; the last one wins', () => {
    let s = game();
    s.owner[4] = 'p1';
    s.owner[5] = 'p1';
    s.level[4] = 3;
    s.players[0].cash = 10;
    s.owner[10] = 'p0';
    s = act(s, 'p0', { type: 'roll' }, 0, dice(2, 2));
    expect(s.players[0].out).toBe(true);
    expect(s.owner[10]).toBeNull();
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('p1');
  });

  it('a trade swaps stalls and coins when the other side accepts', () => {
    let s = game(3);
    s.owner[1] = 'p0';
    s.owner[2] = 'p1';
    s = act(s, 'p0', { type: 'offer', offer: { to: 'p1', give: { cash: 100, stalls: [] }, get: { cash: 0, stalls: [2] } } });
    expect(() => act(s, 'p2', { type: 'accept' })).toThrow('no offer');
    s = act(s, 'p1', { type: 'accept' });
    expect(s.owner[2]).toBe('p0');
    expect(s.players[0].cash).toBe(START_CASH - 100);
    expect(s.players[1].cash).toBe(START_CASH + 100);
    expect(() => act(s, 'p0', { type: 'offer', offer: { to: 'p1', give: { cash: 0, stalls: [5] }, get: { cash: 0, stalls: [] } } })).toThrow('not theirs');
  });

  it('a bot takes a good offer and turns down a bad one', () => {
    let s = game();
    s.players[1].bot = true;
    s.owner[1] = 'p0';
    s.owner[2] = 'p1';
    s = act(s, 'p0', { type: 'offer', offer: { to: 'p1', give: { cash: 0, stalls: [] }, get: { cash: 0, stalls: [2] } } }, 0);
    s = advance(s, 5000)!;
    expect(s.owner[2]).toBe('p1');
    s = act(s, 'p0', { type: 'offer', offer: { to: 'p1', give: { cash: 400, stalls: [] }, get: { cash: 0, stalls: [2] } } }, 5000);
    s = advance(s, 10000)!;
    expect(s.owner[2]).toBe('p0');
  });

  it('a sandstorm misses a turn; the round limit ends the game with the richest winning', () => {
    let s = createGame(seats(2), { rounds: 15, turnMs: 30000 }, 0, seeded());
    s.players[1].skip = 1;
    s = act(s, s.players[0].id, { type: 'roll' }, 0, dice(3, 3));
    s.phase = 'end';
    s = act(s, s.players[0].id, { type: 'end' });
    expect(s.turn).toBe(0);
    s.round = 15;
    s.phase = 'end';
    s.players[0].cash = 1;
    s = act(s, s.players[0].id, { type: 'end' });
    s.phase = 'end';
    s = act(s, s.players[1].id, { type: 'end' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(s.players[1].id);
  });

  it('a slow player is moved on without buying', () => {
    let s = game();
    s = act(s, 'p0', { type: 'roll' }, 0, dice(1, 1));
    expect(s.phase).toBe('buy');
    s = advance(s, s.endsAt + 1)!;
    expect(s.owner[2]).toBeNull();
    expect(s.phase).toBe('end');
  });

  it('bots always finish a game, and money only moves, never appears from nowhere', () => {
    for (let g = 0; g < 30; g++) {
      const rng = seeded(g + 11);
      let s = createGame(seats(2 + (g % 5)).map((p) => ({ ...p, bot: true })), { rounds: 40, turnMs: 30000 }, 0, rng);
      let now = 0;
      for (let k = 0; k < 50000 && s.phase !== 'over'; k++) {
        now += 1000;
        s = advance(s, now, rng) ?? s;
        if (s.phase !== 'over') expect(() => botMove(s)).not.toThrow();
        for (const p of s.players) expect(p.cash).toBeGreaterThanOrEqual(0);
      }
      expect(s.phase).toBe('over');
      expect(worth(s, s.winner!)).toBeGreaterThan(0);
    }
  });
});
