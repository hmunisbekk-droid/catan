import { legalMoves } from './view';
import { player, randInt, robberTargets } from './rules';
import { RESOURCES, type Action, type GameState, type Hand, type Resource, type Rng } from './types';

const pick = <T>(arr: T[], rng: Rng): T => arr[randInt(rng, arr.length)];

function randomCards(hand: Hand | null, n: number, rng: Rng): Partial<Hand> {
  const out: Partial<Hand> = {};
  if (!hand) {
    for (let i = 0; i < n; i++) {
      const r = pick(RESOURCES, rng);
      out[r] = (out[r] ?? 0) + 1;
    }
    return out;
  }
  const pool: Resource[] = RESOURCES.flatMap((r) => Array<Resource>(hand[r]).fill(r));
  for (let i = 0; i < n; i++) {
    const [r] = pool.splice(randInt(rng, pool.length), 1);
    out[r] = (out[r] ?? 0) + 1;
  }
  return out;
}

/**
 * The next required decision, made at random. Used by the turn timer and
 * for a disconnected player's skipped turn: it rolls, discards, picks gold,
 * moves the robber, steals and finally ends the turn.
 */
export function autoAction(s: GameState, rng: Rng): { pid: string; action: Action } | null {
  if (s.phase === 'ended') return null;
  const active = s.turn.active;
  switch (s.phase) {
    case 'setup': {
      const legal = legalMoves(s, active);
      if (s.setup!.step === 'settlement') return { pid: active, action: { type: 'placeSettlement', corner: pick(legal.settlements, rng) } };
      if (legal.roads.length) return { pid: active, action: { type: 'placeRoad', edge: pick(legal.roads, rng) } };
      return { pid: active, action: { type: 'placeShip', edge: pick(legal.ships, rng) } };
    }
    case 'goldChoice': {
      const [pid, n] = Object.entries(s.pendingGold)[0];
      return { pid, action: { type: 'chooseGold', cards: randomCards(null, n, rng) } };
    }
    case 'discard': {
      const [pid, n] = Object.entries(s.pendingDiscards)[0];
      return { pid, action: { type: 'discard', cards: randomCards(player(s, pid).hand, n, rng) } };
    }
    case 'moveRobber': {
      const t = robberTargets(s);
      return { pid: active, action: { type: 'moveRobber', hex: pick([...t.robber, ...t.pirate], rng) } };
    }
    case 'steal':
      return { pid: active, action: { type: 'steal', target: pick(s.robber!.candidates, rng) } };
    case 'roll':
      return { pid: active, action: s.turn.freeRoads ? { type: 'skipFreeRoads' } : { type: 'rollDice' } };
    case 'main':
      return { pid: active, action: s.turn.freeRoads ? { type: 'skipFreeRoads' } : { type: 'endTurn' } };
  }
  return null;
}

/** Players the game is currently waiting on. */
export function waitingOn(s: GameState): string[] {
  if (s.phase === 'discard') return Object.keys(s.pendingDiscards);
  if (s.phase === 'goldChoice') return Object.keys(s.pendingGold);
  if (s.phase === 'ended') return [];
  return [s.turn.active];
}
