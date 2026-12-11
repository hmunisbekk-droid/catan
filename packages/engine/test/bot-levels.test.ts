import { describe, expect, it } from 'vitest';
import { applyAction, botAction, createGame, waitingOn, type BotLevel, type BotMemory, type GameState, type Rng } from '../src';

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

const COLORS = ['red', 'blue', 'white', 'orange'] as const;

/** Plays one game between bots of the given levels; returns the winner's level. */
export function playLevels(levels: BotLevel[], seed: number, mode: 'base' | 'seas' = 'base') {
  const rng = seeded(seed);
  const players = levels.map((_, i) => ({ id: `p${i}`, name: `P${i}`, color: COLORS[i] }));
  const levelOf = Object.fromEntries(players.map((p, i) => [p.id, levels[i]]));
  const memory: Record<string, BotMemory> = Object.fromEntries(players.map((p) => [p.id, {}]));
  let s: GameState = createGame({ id: `lv-${seed}`, players, settings: { mode, tokenMethod: 'random', separatePhases: false, turnTimer: 0 }, rng, now: 0 });
  let now = 0;
  let illegal = 0;
  let offers = 0;
  let trades = 0;
  for (let i = 0; i < 8000 && s.phase !== 'ended'; i++) {
    now += 500;
    // Bots answer offers made to them before the active player moves on.
    const responder = players.find((p) => s.tradeOffers.some((o) => o.to.includes(p.id) && !o.responses[p.id] && o.from !== p.id));
    const pid = responder?.id ?? waitingOn(s)[0];
    const a = botAction(s, pid, rng, { level: levelOf[pid], memory: memory[pid], now });
    if (a === 'wait') continue;
    expect(a, `no move for ${pid} in ${s.phase}`).not.toBeNull();
    if (a!.type === 'offerTrade') offers++;
    if (a!.type === 'confirmTrade') trades++;
    try {
      s = applyAction(s, pid, a!, rng, now);
    } catch (e) {
      illegal++;
      throw new Error(`${levelOf[pid]} bot made an illegal move in ${s.phase}: ${JSON.stringify(a)} (${(e as Error).message})`);
    }
  }
  return { winner: s.winner ? levelOf[s.winner] : null, illegal, offers, trades, turns: s.turn.number };
}

describe('bot levels', () => {
  it('hard bots finish games with legal moves, trade with players, and beat easy bots', () => {
    const wins: Record<string, number> = { easy: 0, normal: 0, hard: 0, none: 0 };
    let offers = 0;
    let trades = 0;
    const lineup: BotLevel[] = ['easy', 'normal', 'hard'];
    const N = Number(process.env.LEVEL_GAMES ?? 30);
    for (let seed = 1; seed <= N; seed++) {
      // Rotate seats so no level always goes first.
      const levels = lineup.map((_, i) => lineup[(i + seed) % 3]);
      const r = playLevels(levels, seed, seed % 5 === 0 ? 'seas' : 'base');
      wins[r.winner ?? 'none']++;
      offers += r.offers;
      trades += r.trades;
    }
    console.log('wins by level', wins, 'offers', offers, 'trades', trades);
    expect(wins.none).toBe(0);
    expect(offers).toBeGreaterThan(0);
    expect(trades).toBeGreaterThan(0);
    expect(wins.hard).toBeGreaterThan(wins.easy);
    expect(wins.hard).toBeGreaterThanOrEqual(wins.normal);
  }, 120_000);
});
