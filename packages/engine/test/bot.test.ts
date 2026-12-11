import { describe, expect, it } from 'vitest';
import {
  MODES,
  applyAction,
  autoAction,
  botAction,
  createGame,
  victoryPoints,
  waitingOn,
  type Action,
  type GameState,
  type Mode,
  type Rng,
} from '../src';

function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLAYERS = [
  { id: 'a', name: 'Ann', color: 'red' as const },
  { id: 'b', name: 'Bob', color: 'blue' as const },
  { id: 'c', name: 'Cat', color: 'white' as const },
  { id: 'd', name: 'Dan', color: 'orange' as const },
];

/** Plays a game where `bots` use botAction and everyone else uses random autoAction. */
function play(mode: Mode, seed: number, bots: string[], n = 4, maxActions = 6000) {
  const rng = seeded(seed);
  let s: GameState = createGame({
    id: `bot-${mode}-${seed}`,
    players: PLAYERS.slice(0, n),
    settings: { mode, tokenMethod: 'random', separatePhases: false, turnTimer: 0 },
    rng,
    now: 0,
  });
  let illegal = 0;
  let actions = 0;
  let perTurn = 0;
  let lastTurn = -1;
  while (s.phase !== 'ended' && actions < maxActions) {
    actions++;
    const pid = waitingOn(s)[0];
    if (s.turn.number !== lastTurn) [lastTurn, perTurn] = [s.turn.number, 0];
    perTurn++;
    expect(perTurn, 'a bot should not loop within one turn').toBeLessThan(60);
    if (bots.includes(pid)) {
      const a = botAction(s, pid, rng);
      expect(a, `bot ${pid} had no move in phase ${s.phase}`).not.toBeNull();
      try {
        s = applyAction(s, pid, a as Action, rng, 0);
        continue;
      } catch (e) {
        illegal++;
        if (illegal < 3) console.log(mode, s.phase, JSON.stringify(a), (e as Error).message);
      }
    }
    const auto = autoAction(s, rng)!;
    s = applyAction(s, auto.pid, auto.action, rng, 0);
  }
  return { s, illegal, actions };
}

describe('bots', () => {
  for (const { id: mode } of MODES) {
    it(`four bots finish a ${mode} game with only legal moves`, () => {
      for (const seed of [1, 2]) {
        const { s, illegal } = play(mode, seed, ['a', 'b', 'c', 'd']);
        expect(illegal).toBe(0);
        expect(s.phase).toBe('ended');
        expect(s.winner).not.toBeNull();
      }
    });
  }

  it('three bots finish a 3-player game', () => {
    const { s, illegal } = play('base', 7, ['a', 'b', 'c'], 3);
    expect(illegal).toBe(0);
    expect(s.phase).toBe('ended');
  });

  it('a bot beats players who only make random required moves', () => {
    let wins = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { s } = play('base', 100 + seed, ['a'], 3, 4000);
      // Random players never build, so the bot is the only one who can get far.
      if (s.winner === 'a' || victoryPoints(s, 'a') > Math.max(victoryPoints(s, 'b'), victoryPoints(s, 'c'))) wins++;
    }
    expect(wins).toBe(6);
  });

  it('accepts a trade that helps, unless the offerer is close to winning', () => {
    const { s: start } = play('base', 3, ['a', 'b', 'c', 'd'], 4, 200);
    const s: GameState = structuredClone(start);
    s.phase = 'main';
    s.turn.active = 'a';
    const bob = s.players.find((p) => p.id === 'b')!;
    // Bob has a city spot's worth of ore and grain except one ore; Ann offers that ore for a brick.
    bob.hand = { brick: 2, lumber: 0, wool: 0, grain: 2, ore: 2 };
    const offer = {
      id: 1, from: 'a', to: ['b'], responses: {}, counterTo: null,
      give: { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 1 },
      receive: { brick: 1, lumber: 0, wool: 0, grain: 0, ore: 0 },
    };
    s.tradeOffers = [offer];
    const answer = (st: GameState) => botAction(st, 'b', seeded(1));
    const legalCity = Object.entries(s.buildings).some(([, b]) => b.owner === 'b' && b.type === 'settlement');
    if (legalCity) expect(answer(s)).toEqual({ type: 'respondTrade', offerId: 1, response: 'accept' });
    // The same offer from someone about to win is declined.
    s.vpTarget = 3;
    expect(answer(s)).toEqual({ type: 'respondTrade', offerId: 1, response: 'decline' });
    // A bot never answers for anyone else and does nothing on others' turns.
    expect(botAction(s, 'c', seeded(1))).toBeNull();
  });
});
