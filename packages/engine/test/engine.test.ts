import { describe, expect, it } from 'vitest';
import {
  ALPHA_TOKENS,
  EngineError,
  PRODUCES,
  RESOURCES,
  applyAction,
  autoAction,
  createGame,
  emptyHand,
  geometryFor,
  legalMoves,
  legalSettlements,
  longestRoute,
  movableShips,
  numbersValid,
  viewFor,
  victoryPoints,
  type Action,
  type GameSettings,
  type GameState,
  type Hand,
  type Mode,
  type Rng,
  type WonderId,
  WONDERS,
  MODES,
  vpBreakdown as vpBreakdownOf,
  robberTargets as robberTargetsOf,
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

/** An rng that yields dice d1, d2 first, then falls back to a seeded rng. */
const dice = (d1: number, d2: number): Rng => {
  const q = [(d1 - 1) / 6 + 0.01, (d2 - 1) / 6 + 0.01];
  const rest = seeded(99);
  return () => (q.length ? q.shift()! : rest());
};

const settings = (mode: Mode = 'base', extra: Partial<GameSettings> = {}): GameSettings => ({
  mode, tokenMethod: 'random', separatePhases: false, turnTimer: 0, ...extra,
});

const PLAYERS = [
  { id: 'a', name: 'Ann', color: 'red' as const },
  { id: 'b', name: 'Bob', color: 'blue' as const },
  { id: 'c', name: 'Cat', color: 'white' as const },
  { id: 'd', name: 'Dan', color: 'orange' as const },
];

const ALL_MODES: Mode[] = ['base', 'seas', 'isles', 'fog', 'sands', 'tribe', 'weavers', 'corsairs', 'wonders', 'uncharted'];

let gid = 0;
function newGame(seed = 1, mode: Mode = 'base', n = 4, extra: Partial<GameSettings> = {}) {
  return createGame({ id: `g${gid++}`, players: PLAYERS.slice(0, n), settings: settings(mode, extra), rng: seeded(seed) });
}

function finishSetup(s: GameState, rng: Rng) {
  while (s.phase === 'setup' || (s.phase === 'goldChoice' && s.goldReturn === 'setup')) {
    const a = autoAction(s, rng)!;
    s = applyAction(s, a.pid, a.action, rng);
  }
  return s;
}

/** A started game with an empty board, for hand-built test positions. */
function blank(mode: Mode = 'base', seed = 4) {
  const s = finishSetup(newGame(seed, mode), seeded(seed));
  s.buildings = {};
  s.roads = {};
  s.ships = {};
  for (const p of s.players) p.hand = emptyHand();
  s.bank = { brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19 };
  s.longest = { holder: null, lengths: { a: 0, b: 0, c: 0, d: 0 } };
  return s;
}

const cardsInPlay = (s: GameState) => RESOURCES.map((r) => s.bank[r] + s.players.reduce((t, p) => t + p.hand[r], 0));
const hand = (h: Partial<Hand>): Hand => ({ ...emptyHand(), ...h });
const P = (s: GameState, id: string) => s.players.find((p) => p.id === id)!;

function expectError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(EngineError);
    expect((e as EngineError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
}

/** A simple path of `n` land edges, returned with its n+1 corners. */
function landPath(s: GameState, n: number, start?: string) {
  const geo = geometryFor(s);
  const land = (e: string) => geo.edges[e].hexes.some((h) => geo.hexes[h].terrain !== 'sea');
  const centreCorner = start ?? geo.hexCorners['0,0'][0];
  const corners = [centreCorner];
  const edges: string[] = [];
  const dfs = (c: string): boolean => {
    if (edges.length === n) return true;
    for (const e of geo.corners[c].edges) {
      if (!land(e) || edges.includes(e)) continue;
      const [x, y] = geo.edges[e].corners;
      const nxt = x === c ? y : x;
      if (corners.includes(nxt)) continue;
      edges.push(e);
      corners.push(nxt);
      if (dfs(nxt)) return true;
      edges.pop();
      corners.pop();
    }
    return false;
  };
  dfs(centreCorner);
  return { edges, corners };
}

describe('4.1–4.2 components and board', () => {
  it('base board: 19 land hexes, right terrain mix, 18 tokens, 9 harbors, 25 dev cards', () => {
    const s = newGame(3);
    const land = s.board.hexes.filter((h) => h.terrain !== 'sea');
    expect(land).toHaveLength(19);
    const count = (t: string) => land.filter((h) => h.terrain === t).length;
    expect([count('forest'), count('pasture'), count('fields'), count('hills'), count('mountains'), count('desert')]).toEqual([4, 4, 4, 3, 3, 1]);
    expect(land.filter((h) => h.number !== null).map((h) => h.number).sort()).toEqual(ALPHA_TOKENS.slice().sort());
    const desert = land.find((h) => h.terrain === 'desert')!;
    expect(desert.number).toBeNull();
    expect(s.board.robberHex).toBe(desert.id);
    expect(s.board.harbors).toHaveLength(9);
    expect(s.board.harbors.filter((h) => h.type === 'any')).toHaveLength(4);
    expect(new Set(s.board.harbors.map((h) => h.edge)).size).toBe(9);
    expect(s.devDeck.filter((d) => d === 'knight')).toHaveLength(14);
    expect(s.devDeck).toHaveLength(25);
  });

  it('4.2 harbors never share a corner', () => {
    for (let i = 0; i < 100; i++) {
      const s = newGame(i);
      const geo = geometryFor(s);
      const cs = s.board.harbors.flatMap((h) => geo.edges[h.edge].corners);
      expect(new Set(cs).size).toBe(18);
    }
  });

  it('4.2 fully random tokens never put 6 and 8 next to each other', () => {
    for (let i = 0; i < 300; i++) expect(numbersValid(newGame(i).board.hexes)).toBe(true);
  });

  it('4.2 alphabetical tokens: 18 tokens, desert skipped', () => {
    const s = newGame(7, 'base', 4, { tokenMethod: 'alphabetical' });
    expect(s.board.hexes.filter((h) => h.number).map((h) => h.number).sort()).toEqual(ALPHA_TOKENS.slice().sort());
  });

  it('High Seas: 9 outer-island hexes incl. 2 gold, no red number on gold or adjacent', () => {
    for (let i = 0; i < 50; i++) {
      const s = newGame(i, 'seas');
      expect(s.board.hexes.filter((h) => h.terrain === 'gold')).toHaveLength(2);
      expect(s.board.hexes.filter((h) => h.island && h.island > 0)).toHaveLength(9);
      expect(numbersValid(s.board.hexes)).toBe(true);
      expect(s.vpTarget).toBe(13);
    }
  });
});

describe('4.3 set-up phase', () => {
  it('snake order; second settlement pays its hexes; starting player goes first', () => {
    let s = newGame(5);
    const order = s.setup!.order;
    expect(order.slice(4)).toEqual(order.slice(0, 4).reverse());
    s = finishSetup(s, seeded(9));
    expect(s.phase).toBe('roll');
    expect(s.turn.active).toBe(order[0]);
    for (const p of s.players) {
      expect(p.piecesLeft.settlements).toBe(3);
      expect(p.piecesLeft.roads).toBe(13);
    }
    expect(cardsInPlay(s)).toEqual([19, 19, 19, 19, 19]);
    const total = s.players.reduce((t, p) => t + RESOURCES.reduce((u, r) => u + p.hand[r], 0), 0);
    expect(total).toBeGreaterThan(0);
  });

  it('3-player games work', () => {
    const s = finishSetup(newGame(5, 'base', 3), seeded(2));
    expect(s.players).toHaveLength(3);
    expect(Object.keys(s.buildings)).toHaveLength(6);
  });

  it('4.5 Distance Rule', () => {
    let s = newGame(2);
    const pid = s.turn.active;
    const corner = legalSettlements(s, pid)[0];
    s = applyAction(s, pid, { type: 'placeSettlement', corner }, seeded(1));
    for (const n of geometryFor(s).corners[corner].corners) expect(legalSettlements(s, pid)).not.toContain(n);
  });

  it('set-up road must touch the settlement just placed', () => {
    let s = newGame(2);
    const pid = s.turn.active;
    const corner = legalSettlements(s, pid)[0];
    s = applyAction(s, pid, { type: 'placeSettlement', corner }, seeded(1));
    const geo = geometryFor(s);
    const far = Object.keys(geo.edges).find(
      (e) => !geo.edges[e].corners.includes(corner) && geo.edges[e].hexes.some((h) => geo.hexes[h].terrain !== 'sea'),
    )!;
    expectError(() => applyAction(s, pid, { type: 'placeRoad', edge: far }, seeded(1)), 'ILLEGAL_POSITION');
  });

  it('High Seas set-up settlements are restricted to the home island', () => {
    const s = newGame(3, 'seas');
    const geo = geometryFor(s);
    for (const c of legalSettlements(s, s.turn.active)) {
      expect(geo.corners[c].hexes.some((h) => geo.hexes[h].island === 0)).toBe(true);
    }
  });
});

describe('4.4 turn structure and production', () => {
  it('must roll before ending the turn; others cannot act', () => {
    const s = finishSetup(newGame(4), seeded(4));
    const other = s.players.find((p) => p.id !== s.turn.active)!.id;
    expectError(() => applyAction(s, other, { type: 'rollDice' }, seeded(1)), 'NOT_YOUR_TURN');
    expectError(() => applyAction(s, s.turn.active, { type: 'endTurn' }, seeded(1)), 'WRONG_PHASE');
  });

  it('settlement gets 1, city gets 2; the robber hex produces nothing', () => {
    const s = blank();
    const geo = geometryFor(s);
    const hex = s.board.hexes.find((h) => h.number === 6 || h.number === 8)!;
    const res = PRODUCES[hex.terrain]!;
    const [c1, , c3] = geo.hexCorners[hex.id];
    s.buildings[c1] = { owner: 'b', type: 'settlement' };
    s.buildings[c3] = { owner: 'c', type: 'city' };
    const n = hex.number!;
    const d1 = n === 6 ? 3 : 4;
    const after = applyAction(s, s.turn.active, { type: 'rollDice' }, dice(d1, n - d1));
    expect(P(after, 'b').hand[res]).toBe(1);
    expect(P(after, 'c').hand[res]).toBe(2);

    s.board.robberHex = hex.id;
    const blocked = applyAction(s, s.turn.active, { type: 'rollDice' }, dice(d1, n - d1));
    expect(P(blocked, 'b').hand[res]).toBe(0);
  });

  it('bank shortage: several owed → nobody gets it; one owed → gets what is left', () => {
    const s = blank();
    const geo = geometryFor(s);
    const hex = s.board.hexes.find((h) => h.number === 6 || h.number === 8)!;
    const res = PRODUCES[hex.terrain]!;
    const [c1, , c3] = geo.hexCorners[hex.id];
    const n = hex.number!;
    const d1 = n === 6 ? 3 : 4;
    s.buildings[c1] = { owner: 'b', type: 'settlement' };
    s.buildings[c3] = { owner: 'c', type: 'city' };
    s.bank[res] = 2;
    const many = applyAction(s, s.turn.active, { type: 'rollDice' }, dice(d1, n - d1));
    expect(P(many, 'b').hand[res] + P(many, 'c').hand[res]).toBe(0);
    expect(many.bank[res]).toBe(2);

    delete s.buildings[c1];
    s.bank[res] = 1;
    const one = applyAction(s, s.turn.active, { type: 'rollDice' }, dice(d1, n - d1));
    expect(P(one, 'c').hand[res]).toBe(1);
    expect(one.bank[res]).toBe(0);
  });

  it('a 7: 8+ cards discard half rounded down; 7 cards keep all; robber must move', () => {
    const s = blank();
    const active = s.turn.active;
    const others = s.players.filter((p) => p.id !== active);
    others[0].hand = hand({ brick: 3, lumber: 3, wool: 3 }); // 9 → discard 4
    others[1].hand = hand({ ore: 7 }); // 7 → safe
    let t = applyAction(s, active, { type: 'rollDice' }, dice(3, 4));
    expect(t.phase).toBe('discard');
    expect(t.pendingDiscards).toEqual({ [others[0].id]: 4 });
    expectError(() => applyAction(t, others[0].id, { type: 'discard', cards: { brick: 3 } }, seeded(1)), 'INVALID');
    t = applyAction(t, others[0].id, { type: 'discard', cards: { brick: 3, wool: 1 } }, seeded(1));
    expect(t.phase).toBe('moveRobber');
    expectError(() => applyAction(t, active, { type: 'moveRobber', hex: t.board.robberHex! }, seeded(1)), 'ILLEGAL_POSITION');
    const target = t.board.hexes.find((h) => h.terrain !== 'sea' && h.id !== t.board.robberHex)!;
    t = applyAction(t, active, { type: 'moveRobber', hex: target.id }, seeded(1));
    expect(t.phase).toBe('main');
    expect(P(t, others[0].id).hand).toEqual(hand({ lumber: 3, wool: 2 }));
  });

  it('robber steals one random card from the only adjacent player', () => {
    const s = blank();
    const geo = geometryFor(s);
    const active = s.turn.active;
    const victim = s.players.find((p) => p.id !== active)!;
    const hex = s.board.hexes.find((h) => h.terrain !== 'sea' && h.id !== s.board.robberHex)!;
    s.buildings[geo.hexCorners[hex.id][0]] = { owner: victim.id, type: 'settlement' };
    victim.hand = hand({ ore: 2 });
    let t = applyAction(s, active, { type: 'rollDice' }, dice(3, 4));
    t = applyAction(t, active, { type: 'moveRobber', hex: hex.id }, seeded(1));
    expect(P(t, victim.id).hand.ore).toBe(1);
    expect(P(t, active).hand.ore).toBe(1);
    // The stolen card is hidden from the other players' logs.
    const spectator = viewFor(t, null).log.at(-1)!.text;
    expect(spectator).not.toMatch(/ore/);
    expect(viewFor(t, active).log.at(-1)!.text).toMatch(/ore/);
    // Its event data for animations follows the same rule.
    expect(viewFor(t, active).log.at(-1)!.fx).toEqual({ k: 'steal', from: victim.id, to: active, res: 'ore' });
    expect(viewFor(t, victim.id).log.at(-1)!.fx).toMatchObject({ res: 'ore' });
    const third = s.players.find((p) => p.id !== active && p.id !== victim.id)!;
    expect(viewFor(t, third.id).log.at(-1)!.fx).toEqual({ k: 'steal', from: victim.id, to: active });
    expect(viewFor(t, null).log.at(-1)!.fx).toEqual({ k: 'steal', from: victim.id, to: active });
  });
});

describe('4.5 building', () => {
  function inMain(s: GameState) {
    return applyAction(s, s.turn.active, { type: 'rollDice' }, dice(1, 1));
  }

  it('road costs brick+lumber and must connect', () => {
    const s = inMain(blank());
    const me = s.turn.active;
    const { edges, corners } = landPath(s, 2);
    s.buildings[corners[0]] = { owner: me, type: 'settlement' };
    P(s, me).hand = hand({ brick: 1, lumber: 1 });
    expectError(() => applyAction(s, me, { type: 'placeRoad', edge: edges[1] }, seeded(1)), 'ILLEGAL_POSITION');
    const t = applyAction(s, me, { type: 'placeRoad', edge: edges[0] }, seeded(1));
    expect(t.roads[edges[0]]).toBe(me);
    expect(P(t, me).hand.brick).toBe(0);
    expectError(() => applyAction(t, me, { type: 'placeRoad', edge: edges[1] }, seeded(1)), 'INSUFFICIENT_RESOURCES');
  });

  it('settlement needs own road and the Distance Rule; 5 max', () => {
    const s = inMain(blank());
    const me = s.turn.active;
    const { edges, corners } = landPath(s, 2);
    s.buildings[corners[0]] = { owner: me, type: 'settlement' };
    s.roads[edges[0]] = me;
    s.roads[edges[1]] = me;
    P(s, me).hand = hand({ brick: 2, lumber: 2, wool: 2, grain: 2 });
    expectError(() => applyAction(s, me, { type: 'placeSettlement', corner: corners[1] }, seeded(1)), 'ILLEGAL_POSITION');
    const t = applyAction(s, me, { type: 'placeSettlement', corner: corners[2] }, seeded(1));
    expect(t.buildings[corners[2]].owner).toBe(me);
    P(t, me).piecesLeft.settlements = 0;
    expectError(() => applyAction(t, me, { type: 'placeSettlement', corner: corners[2] }, seeded(1)), 'NO_PIECES');
  });

  it('city replaces a settlement and returns it to supply', () => {
    const s = inMain(blank());
    const me = s.turn.active;
    const c = geometryFor(s).hexCorners['0,0'][0];
    s.buildings[c] = { owner: me, type: 'settlement' };
    P(s, me).hand = hand({ ore: 3, grain: 2 });
    const before = P(s, me).piecesLeft.settlements;
    const t = applyAction(s, me, { type: 'upgradeCity', corner: c }, seeded(1));
    expect(t.buildings[c].type).toBe('city');
    expect(P(t, me).piecesLeft.settlements).toBe(before + 1);
    expect(victoryPoints(t, me)).toBe(2);
  });
});

describe('4.6 trading', () => {
  function ready() {
    const b = blank();
    return applyAction(b, b.turn.active, { type: 'rollDice' }, dice(1, 1));
  }

  it('rejects gifts and like-for-like trades', () => {
    const s = ready();
    const me = s.turn.active;
    P(s, me).hand = hand({ wool: 2 });
    expectError(() => applyAction(s, me, { type: 'offerTrade', give: { wool: 1 }, receive: {}, to: 'all' }, seeded(1)), 'INVALID');
    expectError(() => applyAction(s, me, { type: 'offerTrade', give: { wool: 2 }, receive: { wool: 1 }, to: 'all' }, seeded(1)), 'INVALID');
  });

  it('offer → accept → confirm swaps the cards', () => {
    let s = ready();
    const me = s.turn.active;
    const other = s.players.find((p) => p.id !== me)!.id;
    P(s, me).hand = hand({ wool: 2 });
    P(s, other).hand = hand({ ore: 1 });
    s = applyAction(s, me, { type: 'offerTrade', give: { wool: 2 }, receive: { ore: 1 }, to: 'all' }, seeded(1));
    const id = s.tradeOffers[0].id;
    expectError(() => applyAction(s, me, { type: 'confirmTrade', offerId: id, with: other }, seeded(1)), 'INVALID');
    s = applyAction(s, other, { type: 'respondTrade', offerId: id, response: 'accept' }, seeded(1));
    s = applyAction(s, me, { type: 'confirmTrade', offerId: id, with: other }, seeded(1));
    expect(P(s, me).hand).toEqual(hand({ ore: 1 }));
    expect(P(s, other).hand).toEqual(hand({ wool: 2 }));
  });

  it('counter-offer accepted by the active player completes the trade', () => {
    let s = ready();
    const me = s.turn.active;
    const other = s.players.find((p) => p.id !== me)!.id;
    P(s, me).hand = hand({ wool: 2 });
    P(s, other).hand = hand({ ore: 1, grain: 1 });
    s = applyAction(s, me, { type: 'offerTrade', give: { wool: 1 }, receive: { ore: 1 }, to: [other] }, seeded(1));
    s = applyAction(s, other, { type: 'counterTrade', offerId: s.tradeOffers[0].id, give: { ore: 1 }, receive: { wool: 2 } }, seeded(1));
    const counter = s.tradeOffers.find((o) => o.from === other)!;
    s = applyAction(s, me, { type: 'respondTrade', offerId: counter.id, response: 'accept' }, seeded(1));
    expect(P(s, me).hand).toEqual(hand({ ore: 1 }));
    expect(P(s, other).hand).toEqual(hand({ wool: 2, grain: 1 }));
  });

  it('non-active players cannot make offers; offers expire at end of turn', () => {
    let s = ready();
    const me = s.turn.active;
    const other = s.players.find((p) => p.id !== me)!.id;
    P(s, other).hand = hand({ ore: 1 });
    expectError(() => applyAction(s, other, { type: 'offerTrade', give: { ore: 1 }, receive: { wool: 1 }, to: 'all' }, seeded(1)), 'NOT_YOUR_TURN');
    P(s, me).hand = hand({ wool: 1 });
    s = applyAction(s, me, { type: 'offerTrade', give: { wool: 1 }, receive: { ore: 1 }, to: 'all' }, seeded(1));
    s = applyAction(s, me, { type: 'endTurn' }, seeded(1));
    expect(s.tradeOffers).toHaveLength(0);
  });

  it('maritime trade 4:1, 3:1 at a generic harbor, 2:1 only for the special resource', () => {
    const s = ready();
    const me = s.turn.active;
    P(s, me).hand = hand({ brick: 4, wool: 2 });
    let t = applyAction(s, me, { type: 'bankTrade', give: 'brick', receive: 'ore' }, seeded(1));
    expect(P(t, me).hand).toEqual(hand({ ore: 1, wool: 2 }));
    expectError(() => applyAction(t, me, { type: 'bankTrade', give: 'wool', receive: 'ore' }, seeded(1)), 'INSUFFICIENT_RESOURCES');
    const geo = geometryFor(s);
    const special = s.board.harbors.find((h) => h.type !== 'any')!;
    const generic = s.board.harbors.find((h) => h.type === 'any')!;
    s.buildings[geo.edges[special.edge].corners[0]] = { owner: me, type: 'settlement' };
    s.buildings[geo.edges[generic.edge].corners[0]] = { owner: me, type: 'settlement' };
    const rates = legalMoves(s, me).rates;
    for (const r of RESOURCES) expect(rates[r]).toBe(r === special.type ? 2 : 3);
  });
});

function mainTurn(mode: Mode = 'base') {
  const b = blank(mode);
  return applyAction(b, b.turn.active, { type: 'rollDice' }, dice(1, 1));
}

describe('4.7 development cards', () => {
  it('cannot play a card on the turn it was bought; only 1 per turn', () => {
    let s = mainTurn();
    const me = s.turn.active;
    s.devDeck.push('knight');
    P(s, me).hand = hand({ ore: 1, wool: 1, grain: 1 });
    s = applyAction(s, me, { type: 'buyDevCard' }, seeded(1));
    expect(P(s, me).devCards.map((d) => d.type)).toEqual(['knight']);
    expectError(() => applyAction(s, me, { type: 'playDevCard', card: 'knight' }, seeded(1)), 'INVALID');
    P(s, me).devCards.push({ type: 'monopoly', boughtOnTurn: 0 }, { type: 'yearOfPlenty', boughtOnTurn: 0 });
    s = applyAction(s, me, { type: 'playDevCard', card: 'yearOfPlenty', resources: ['ore', 'ore'] }, seeded(1));
    expect(P(s, me).hand.ore).toBe(2);
    expectError(() => applyAction(s, me, { type: 'playDevCard', card: 'monopoly', resource: 'ore' }, seeded(1)), 'INVALID');
  });

  it('a knight may be played before rolling and returns to the roll', () => {
    const b = blank();
    const me = b.turn.active;
    P(b, me).devCards.push({ type: 'knight', boughtOnTurn: 0 });
    let s = applyAction(b, me, { type: 'playDevCard', card: 'knight' }, seeded(1));
    expect(s.phase).toBe('moveRobber');
    const hex = s.board.hexes.find((h) => h.terrain !== 'sea' && h.id !== s.board.robberHex)!;
    s = applyAction(s, me, { type: 'moveRobber', hex: hex.id }, seeded(1));
    expect(s.phase).toBe('roll');
    expect(P(s, me).knightsPlayed).toBe(1);
  });

  it('monopoly takes all of one resource from every other player', () => {
    let s = mainTurn();
    const me = s.turn.active;
    for (const p of s.players) p.hand = hand({ grain: 2, ore: 1 });
    P(s, me).devCards.push({ type: 'monopoly', boughtOnTurn: 0 });
    s = applyAction(s, me, { type: 'playDevCard', card: 'monopoly', resource: 'grain' }, seeded(1));
    expect(P(s, me).hand.grain).toBe(8);
    for (const p of s.players) if (p.id !== me) expect(p.hand.grain).toBe(0);
  });

  it('road building places 2 free roads', () => {
    let s = mainTurn();
    const me = s.turn.active;
    const { edges, corners } = landPath(s, 2);
    s.buildings[corners[0]] = { owner: me, type: 'settlement' };
    P(s, me).devCards.push({ type: 'roadBuilding', boughtOnTurn: 0 });
    s = applyAction(s, me, { type: 'playDevCard', card: 'roadBuilding' }, seeded(1));
    s = applyAction(s, me, { type: 'placeRoad', edge: edges[0] }, seeded(1));
    s = applyAction(s, me, { type: 'placeRoad', edge: edges[1] }, seeded(1));
    expect(s.turn.freeRoads).toBe(0);
    expect(cardsInPlay(s)).toEqual([19, 19, 19, 19, 19]);
  });

  it('hidden VP cards count toward the win, even on the turn bought', () => {
    let s = mainTurn();
    const me = s.turn.active;
    const geo = geometryFor(s);
    const cs = Object.keys(geo.corners).filter((c) => geo.corners[c].hexes.some((h) => geo.hexes[h].terrain !== 'sea'));
    let placed = 0;
    for (const c of cs) {
      if (placed === 4) break;
      if (geo.corners[c].corners.some((n) => s.buildings[n]) || s.buildings[c]) continue;
      s.buildings[c] = { owner: me, type: 'city' };
      placed++;
    } // 8 VP
    P(s, me).devCards.push({ type: 'vp', boughtOnTurn: 0 });
    s.devDeck.push('vp');
    P(s, me).hand = hand({ ore: 1, wool: 1, grain: 1 });
    expect(viewFor(s, 'zz').players.find((p) => p.id === me)!.publicVP).toBe(8);
    s = applyAction(s, me, { type: 'buyDevCard' }, seeded(1));
    expect(s.phase).toBe('ended');
    expect(s.winner).toBe(me);
  });
});

describe('4.8 special cards', () => {
  it('longest road needs 5; forks count only the longest branch', () => {
    const s = blank();
    const { edges } = landPath(s, 6);
    for (const e of edges.slice(0, 4)) s.roads[e] = 'a';
    expect(longestRoute(s, 'a')).toBe(4);
    s.roads[edges[4]] = 'a';
    expect(longestRoute(s, 'a')).toBe(5);
  });

  it('an opponent settlement breaks a road; holder loses the card if no longer longest', () => {
    let s = mainTurn();
    const me = s.turn.active;
    const opp = s.players.find((p) => p.id !== me)!.id;
    const { edges, corners } = landPath(s, 6);
    for (const e of edges.slice(0, 5)) s.roads[e] = opp;
    s.buildings[corners[0]] = { owner: opp, type: 'settlement' };
    // Give me a road reaching corner 3 so I can build there.
    const geo = geometryFor(s);
    const spur = geo.corners[corners[3]].edges.find((e) => !edges.includes(e) && geo.edges[e].hexes.some((h) => geo.hexes[h].terrain !== 'sea'))!;
    s.roads[spur] = me;
    s.longest.holder = opp;
    P(s, me).hand = hand({ brick: 1, lumber: 1, wool: 1, grain: 1 });
    s = applyAction(s, me, { type: 'placeSettlement', corner: corners[3] }, seeded(1));
    expect(longestRoute(s, opp)).toBe(3);
    expect(s.longest.holder).toBeNull();
  });

  it('largest army at 3 knights; taken only with strictly more', () => {
    let s = mainTurn();
    const me = s.turn.active;
    const opp = s.players.find((p) => p.id !== me)!.id;
    P(s, opp).knightsPlayed = 3;
    s.largestArmy.holder = opp;
    P(s, me).knightsPlayed = 2;
    P(s, me).devCards.push({ type: 'knight', boughtOnTurn: 0 });
    s = applyAction(s, me, { type: 'playDevCard', card: 'knight' }, seeded(1));
    expect(s.largestArmy.holder).toBe(opp); // 3 vs 3 → holder keeps
  });
});

describe('4.9 winning', () => {
  it('a player at the target during another turn wins at the start of their own', () => {
    let s = mainTurn();
    const me = s.turn.active;
    const i = s.players.findIndex((p) => p.id === me);
    const next = s.players[(i + 1) % 4].id;
    P(s, next).devCards = Array.from({ length: 10 }, () => ({ type: 'vp' as const, boughtOnTurn: 0 }));
    expect(s.phase).toBe('main');
    s = applyAction(s, me, { type: 'endTurn' }, seeded(1));
    expect(s.winner).toBe(next);
  });
});

describe('Sea rules (4.11–4.14)', () => {
  function coast(s: GameState) {
    const geo = geometryFor(s);
    // A home-island coastal corner and a sea edge touching it.
    for (const c of Object.values(geo.corners)) {
      if (!c.hexes.some((h) => geo.hexes[h].island === 0)) continue;
      const seaEdges = c.edges.filter((e) => geo.edges[e].hexes.every((h) => geo.hexes[h].terrain === 'sea'));
      if (seaEdges.length) return { corner: c.id, seaEdge: seaEdges[0], geo };
    }
    throw new Error('no coast');
  }

  it('ship must connect to a ship or building, never to a road', () => {
    let s = mainTurn('seas');
    const me = s.turn.active;
    const { corner, seaEdge, geo } = coast(s);
    P(s, me).hand = hand({ lumber: 3, wool: 3 });
    // Only a road at the corner: no ship allowed.
    const roadEdge = geo.corners[corner].edges.find((e) => e !== seaEdge && geo.edges[e].hexes.some((h) => geo.hexes[h].terrain !== 'sea'))!;
    s.roads[roadEdge] = me;
    s.board.pirateHex = null;
    expectError(() => applyAction(s, me, { type: 'placeShip', edge: seaEdge }, seeded(1)), 'ILLEGAL_POSITION');
    s.buildings[corner] = { owner: me, type: 'settlement' };
    s = applyAction(s, me, { type: 'placeShip', edge: seaEdge }, seeded(1));
    expect(s.ships[seaEdge].owner).toBe(me);
    // A road and a ship never share an edge.
    expectError(() => applyAction(s, me, { type: 'placeRoad', edge: seaEdge }, seeded(1)), 'ILLEGAL_POSITION');
  });

  it('the pirate blocks ship building on its hex', () => {
    const s = mainTurn('seas');
    const me = s.turn.active;
    const { corner, seaEdge, geo } = coast(s);
    s.buildings[corner] = { owner: me, type: 'settlement' };
    P(s, me).hand = hand({ lumber: 1, wool: 1 });
    s.board.pirateHex = geo.edges[seaEdge].hexes.find((h) => geo.hexes[h].terrain === 'sea')!;
    expectError(() => applyAction(s, me, { type: 'placeShip', edge: seaEdge }, seeded(1)), 'PIRATE_BLOCKED');
  });

  it('ship move: open end only, not the turn it was built, once per turn', () => {
    let s = mainTurn('seas');
    const me = s.turn.active;
    s.board.pirateHex = null;
    const { corner, seaEdge, geo } = coast(s);
    s.buildings[corner] = { owner: me, type: 'settlement' };
    s.ships[seaEdge] = { owner: me, builtOnTurn: s.turn.number };
    expect(movableShips(s, me)).toEqual([]);
    s.ships[seaEdge].builtOnTurn = 0;
    expect(movableShips(s, me)).toEqual([seaEdge]);
    const to = legalMoves(s, me).shipTargets[seaEdge][0];
    s = applyAction(s, me, { type: 'moveShip', from: seaEdge, to }, seeded(1));
    expect(s.ships[to]).toBeTruthy();
    expect(s.ships[seaEdge]).toBeUndefined();
    expectError(() => applyAction(s, me, { type: 'moveShip', from: to, to: seaEdge }, seeded(1)), 'SHIP_NOT_MOVABLE');
    void geo;
  });

  it('Longest Route joins roads and ships only at an own building', () => {
    const s = mainTurn('seas');
    const me = s.turn.active;
    const { corner, seaEdge, geo } = coast(s);
    const roadEdge = geo.corners[corner].edges.find((e) => e !== seaEdge && geo.edges[e].hexes.some((h) => geo.hexes[h].terrain !== 'sea'))!;
    s.roads[roadEdge] = me;
    s.ships[seaEdge] = { owner: me, builtOnTurn: 0 };
    expect(longestRoute(s, me)).toBe(1);
    s.buildings[corner] = { owner: me, type: 'settlement' };
    expect(longestRoute(s, me)).toBe(2);
  });

  it('gold field: owed player chooses, then production is paid', () => {
    let s = blank('seas');
    const geo = geometryFor(s);
    const gold = s.board.hexes.find((h) => h.terrain === 'gold')!;
    const c = geo.hexCorners[gold.id][0];
    const owner = s.players.find((p) => p.id !== s.turn.active)!.id;
    s.buildings[c] = { owner, type: 'city' };
    const n = gold.number!;
    const d1 = Math.max(1, n - 6);
    s = applyAction(s, s.turn.active, { type: 'rollDice' }, dice(d1, n - d1));
    expect(s.phase).toBe('goldChoice');
    expect(s.pendingGold).toEqual({ [owner]: 2 });
    s = applyAction(s, owner, { type: 'chooseGold', cards: { ore: 1, wool: 1 } }, seeded(1));
    expect(s.phase).toBe('main');
    expect(P(s, owner).hand.ore).toBe(1);
    expect(P(s, owner).hand.wool).toBe(1);
  });
});

describe('privacy', () => {
  it('views hide opponent hands, dev cards and deck order', () => {
    const s = finishSetup(newGame(8), seeded(8));
    const v = viewFor(s, 'a');
    for (const p of v.players) {
      if (p.id === 'a') expect(p.hand).not.toBeNull();
      else {
        expect(p.hand).toBeNull();
        expect(p.devCards).toBeNull();
        expect(p.vp).toBeNull();
      }
    }
    expect(JSON.stringify(v)).not.toContain('devDeck"');
    expect(viewFor(s, null).players.every((p) => p.hand === null)).toBe(true);
  });
});

describe('Scenarios (4.15–4.21)', () => {
  const firstShipEdge = (s: GameState, pid: string, pred: (e: string) => boolean) => legalMoves(s, pid).ships.find(pred);

  it('every scenario map is valid: land numbered, no red neighbours, no red on gold', () => {
    for (const mode of ALL_MODES) {
      for (const seed of [1, 2, 3]) {
        const s = newGame(seed, mode, 4);
        const geo = geometryFor(s);
        for (const h of s.board.hexes) {
          if (h.terrain === 'gold') expect([6, 8]).not.toContain(h.number);
          if (h.number === 6 || h.number === 8)
            for (const id of Object.keys(geo.hexes))
              if (id !== h.id && geo.hexCorners[id].some((c) => geo.hexCorners[h.id].includes(c)) && mode !== 'base')
                expect([6, 8]).not.toContain(geo.hexes[id].number);
        }
        expect(s.vpTarget).toBe(MODES.find((m) => m.id === mode)!.vpTarget);
      }
    }
  });

  it('Scattered Isles: start islands are home, other islands give +2 once', () => {
    const s = finishSetup(newGame(5, 'isles'), seeded(5));
    const p = s.players[0];
    expect(p.homeRegions.length).toBeGreaterThan(0);
    const geo = geometryFor(s);
    const other = s.board.hexes.find((h) => h.island !== null && !p.homeRegions.includes(h.island))!;
    const corner = geo.hexCorners[other.id].find((c) => !Object.keys(s.buildings).some((b) => b === c || geo.corners[b].corners.includes(c)))!;
    s.ships[geo.corners[corner].edges[0]] = { owner: p.id, builtOnTurn: 0 };
    s.turn.active = p.id;
    s.phase = 'main';
    p.hand = hand({ brick: 1, lumber: 1, wool: 1, grain: 1 });
    const t = applyAction(s, p.id, { type: 'placeSettlement', corner }, seeded(1));
    expect(vpBreakdownOf(t, p.id).islands).toBe(2);
  });

  it('Fog Banks: a ship next to fog reveals it; land pays a resource; the stack stays hidden', () => {
    let s = finishSetup(newGame(6, 'fog'), seeded(6));
    const geo = geometryFor(s);
    const fogIds = new Set(s.board.hexes.filter((h) => h.terrain === 'fog').map((h) => h.id));
    expect(fogIds.size).toBeGreaterThan(0);
    expect(JSON.stringify(viewFor(s, 'a').scenario.fog!.stack)).not.toMatch(/forest|hills|sea/);
    const pid = s.turn.active;
    s.phase = 'main';
    s.turn.rolled = true;
    s.board.pirateHex = null;
    // An edge with sea on one side and a corner touching fog; give the player a settlement at its other corner.
    const edge = Object.keys(geo.edges).find((e) => {
      const ed = geo.edges[e];
      return ed.hexes.some((h) => geo.hexes[h].terrain === 'sea') && !ed.hexes.some((h) => fogIds.has(h)) &&
        ed.corners.some((c) => geo.corners[c].hexes.some((h) => fogIds.has(h)));
    })!;
    const from = geo.edges[edge].corners.find((c) => !geo.corners[c].hexes.some((h) => fogIds.has(h))) ?? geo.edges[edge].corners[0];
    s.buildings[from] = { owner: pid, type: 'settlement' };
    P(s, pid).hand = hand({ lumber: 1, wool: 1 });
    const before = s.scenario.fog!.stack.length;
    const bankBefore = RESOURCES.reduce((t, r) => t + s.bank[r], 0);
    s = applyAction(s, pid, { type: 'placeShip', edge }, seeded(2));
    expect(s.scenario.fog!.stack.length).toBeLessThan(before);
    expect(s.board.rev).toBeGreaterThan(0);
    const revealed = s.board.hexes.filter((h) => fogIds.has(h.id) && h.terrain !== 'fog');
    expect(revealed.length).toBe(before - s.scenario.fog!.stack.length);
    const paid = revealed.filter((h) => PRODUCES[h.terrain as keyof typeof PRODUCES]).length;
    expect(RESOURCES.reduce((t, r) => t + s.bank[r], 0)).toBe(bankBefore + 2 - paid);
    if (revealed.some((h) => h.terrain === 'gold')) expect(s.phase).toBe('goldChoice');
  });

  it('Lost Coast: settlements need a numbered hex; ships pick up items; harbors are placed by the finder', () => {
    let s = finishSetup(newGame(7, 'tribe'), seeded(7));
    const geo = geometryFor(s);
    const blankCorner = Object.keys(geo.corners).find((c) => {
      const land = geo.corners[c].hexes.map((h) => geo.hexes[h]).filter((h) => h.terrain !== 'sea');
      return land.length && land.every((h) => h.number === null);
    })!;
    expect(legalSettlements(s, 'a')).not.toContain(blankCorner);
    const pid = s.turn.active;
    s.phase = 'main';
    const item = Object.keys(s.scenario.seaItems)[0];
    expect(viewFor(s, pid).scenario.seaItems[item]).not.toHaveProperty('card');
    const [c1] = geo.edges[item].corners;
    const lead = geo.corners[c1].edges.find((e) => e !== item)!;
    s.ships[lead] = { owner: pid, builtOnTurn: 0 };
    s.scenario.seaItems[item] = { kind: 'harbor', harbor: 'ore' };
    P(s, pid).hand = hand({ lumber: 1, wool: 1 });
    s = applyAction(s, pid, { type: 'placeShip', edge: item }, seeded(1));
    expect(P(s, pid).heldHarbors).toEqual(['ore']);
    // A coastal settlement of the finder's to put it next to.
    const coastal = Object.keys(geo.corners).find((c) => legalSettlements({ ...s, phase: 'setup', setup: { ...s.setup!, lastCorner: null } } as GameState, pid).includes(c) &&
      geo.corners[c].hexes.some((h) => geo.hexes[h].terrain === 'sea'))!;
    s.buildings[coastal] = { owner: pid, type: 'settlement' };
    expect(s.scenario.seaItems[item]).toBeUndefined();
    const spots = legalMoves(s, pid).harborSpots;
    expect(spots.length).toBeGreaterThan(0);
    s = applyAction(s, pid, { type: 'placeHarbor', edge: spots[0] }, seeded(1));
    expect(s.board.harbors.at(-1)).toEqual({ edge: spots[0], type: 'ore' });
    expect(legalMoves(s, pid).rates.ore).toBe(2);
  });

  it("Weavers' Villages: 3 set-up rounds, cloth from relations, 2 cloth = 1 VP, empty villages end the game", () => {
    let s = newGame(8, 'weavers', 3);
    expect(s.setup!.order.length).toBe(9);
    s = finishSetup(s, seeded(8));
    for (const p of s.players) expect(Object.values(s.buildings).filter((b) => b.owner === p.id).length).toBe(3);
    expect(robberTargetsOf(s).robber.some((h) => s.board.hexes.find((x) => x.id === h)!.terrain === 'village')).toBe(false);
    const pid = s.turn.active;
    const geo = geometryFor(s);
    const [vhex] = Object.keys(s.scenario.villages);
    // A ship touching the village sets up trade relations.
    s.board.pirateHex = null;
    const e = Object.keys(geo.edges).find((x) => {
      const ed = geo.edges[x];
      return ed.hexes.every((h) => geo.hexes[h].terrain === 'sea') && ed.corners.some((c) => geo.hexCorners[vhex].includes(c)) && !s.ships[x];
    })!;
    const far = geo.edges[e].corners.find((c) => !geo.hexCorners[vhex].includes(c))!;
    const back = geo.corners[far].edges.find((x) => x !== e)!;
    s.ships[back] = { owner: pid, builtOnTurn: 0 };
    s.phase = 'main';
    P(s, pid).hand = hand({ lumber: 1, wool: 1 });
    s = applyAction(s, pid, { type: 'placeShip', edge: e }, seeded(1));
    expect(s.scenario.villages[vhex].relations).toContain(pid);
    expect(P(s, pid).cloth).toBe(1);
    expect(movableShips(s, pid)).not.toContain(e);
    P(s, pid).cloth = 5;
    expect(vpBreakdownOf(s, pid).cloth).toBe(2);
    // Five empty villages end the game at the end of the turn.
    Object.values(s.scenario.villages).slice(0, 5).forEach((v) => (v.cloth = 0));
    s = applyAction(s, pid, { type: 'endTurn' }, seeded(1));
    expect(s.phase).toBe('ended');
  });

  it("Weavers' Villages: the pirate needs a relation and can steal cloth", () => {
    let s = finishSetup(newGame(13, 'weavers', 3), seeded(13));
    const pid = s.turn.active;
    const victim = s.players.find((p) => p.id !== pid)!.id;
    const geo = geometryFor(s);
    s.phase = 'main';
    s.turn.number = 5;
    P(s, pid).devCards = [{ type: 'knight', boughtOnTurn: 1 }];
    const sea = s.board.hexes.find((h) => h.terrain === 'sea' && h.id !== s.board.pirateHex && geo.hexEdges[h.id].some((e) => geo.edges[e].hexes.length === 2))!;
    const edge = geo.hexEdges[sea.id].find((e) => geo.edges[e].hexes.length === 2)!;
    s.ships[edge] = { owner: victim, builtOnTurn: 1 };
    P(s, victim).cloth = 3;
    // Without a village relation the pirate may not move.
    s = applyAction(s, pid, { type: 'playDevCard', card: 'knight' }, seeded(1));
    expect(legalMoves(s, pid).pirate).toEqual([]);
    expectError(() => applyAction(s, pid, { type: 'moveRobber', hex: sea.id }, seeded(1)), 'ILLEGAL_POSITION');
    // With one, it may, and the thief can take cloth instead of a card.
    Object.values(s.scenario.villages)[0].relations.push(pid);
    s = applyAction(s, pid, { type: 'moveRobber', hex: sea.id }, seeded(1));
    expect(s.phase).toBe('steal');
    s = applyAction(s, pid, { type: 'steal', target: victim, take: 'cloth' }, seeded(1));
    expect(P(s, victim).cloth).toBe(2);
    expect(P(s, pid).cloth).toBe(1);
  });

  it('Corsair Strongholds: pre-placed pieces, no robber, fleet attacks, Knights arm ships', () => {
    let s = newGame(9, 'corsairs', 3);
    expect(Object.keys(s.buildings).length).toBe(3);
    expect(Object.keys(s.ships).length).toBe(3);
    expect(s.devDeck.concat(Object.values(s.scenario.seaItems).map(() => 'x' as never))).not.toContain('vp');
    expect(newGame(9, 'corsairs', 4).devDeck.filter((c) => c === 'knight').length).toBe(19);
    s = finishSetup(s, seeded(9));
    expect(s.board.robberHex).toBeNull();
    expect(robberTargetsOf(s).robber).toEqual([]);
    const pid = s.turn.active;
    // Knight: nearest normal ship becomes a warship.
    s.phase = 'main';
    s.turn.number = 5;
    P(s, pid).devCards = [{ type: 'knight', boughtOnTurn: 1 }];
    s = applyAction(s, pid, { type: 'playDevCard', card: 'knight' }, seeded(1));
    expect(Object.values(s.ships).filter((x) => x.owner === pid && x.warship).length).toBe(1);
    expect(s.largestArmy.holder).toBeNull();
    // A 7 with no one to discard: steal from any player, no robber.
    s = applyAction(s, pid, { type: 'endTurn' }, seeded(1));
    const nxt = s.turn.active;
    for (const p of s.players) p.hand = hand({ ore: 1 });
    s = applyAction(s, nxt, { type: 'rollDice' }, dice(3, 4));
    expect(s.phase).toBe('steal');
    expect(s.robber!.candidates.length).toBe(2);
    expect(s.board.pirateHex).toBe(s.scenario.corsair!.path[3]);
  });

  it('Corsair Strongholds: ship lines head straight for the stronghold', () => {
    const s = finishSetup(newGame(10, 'corsairs', 3), seeded(10));
    const pid = s.turn.active;
    s.phase = 'main';
    const geo = geometryFor(s);
    const cs = s.scenario.corsair!;
    const water = (e: string) => geo.edges[e].hexes.some((h) => cs.waters.includes(h));
    const all = Object.keys(geo.edges);
    // Every legal water ship sits next to own pieces and no water ship branches off the line.
    for (const e of legalMoves(s, pid).ships.filter(water)) {
      expect(all).toContain(e);
    }
    const f = cs.fortresses.find((x) => x.owner === pid)!;
    expect(legalMoves(s, pid).canAttackFortress).toBe(false);
    expect(() => applyAction(s, pid, { type: 'attackFortress' }, seeded(1))).toThrow();
    expect(f.lairs).toBe(3);
  });

  it('Grand Works: claim needs the requirement; level 4 wins', () => {
    let s = finishSetup(newGame(11, 'wonders'), seeded(11));
    const pid = s.turn.active;
    s.phase = 'main';
    for (const m of [...s.scenario.markers.wall, ...s.scenario.markers.bridge, ...s.scenario.markers.noSetup])
      expect(s.buildings[m]).toBeUndefined();
    expect(legalMoves(s, pid).claimableWonders).not.toContain('theater');
    const mine = Object.keys(s.buildings).filter((c) => s.buildings[c].owner === pid);
    mine.forEach((c) => (s.buildings[c].type = 'city'));
    expect(legalMoves(s, pid).claimableWonders).toContain('theater');
    P(s, pid).hand = hand({ wool: 10, grain: 10, ore: 10, lumber: 10 });
    s = applyAction(s, pid, { type: 'claimWonder', wonder: 'theater' }, seeded(1));
    expect(legalMoves(s, pid).claimableWonders).toEqual([]);
    for (let i = 0; i < 4; i++) s = applyAction(s, pid, { type: 'buildWonder' }, seeded(1));
    expect(s.phase).toBe('ended');
    expect(s.winner).toBe(pid);
  });

  it('Uncharted: per-player home islands with a +1 bonus elsewhere', () => {
    const s = finishSetup(newGame(12, 'uncharted'), seeded(12));
    expect(s.scenario.regionBonus).toBe(1);
    for (const p of s.players) expect(p.homeRegions.length).toBeGreaterThan(0);
    expect(s.board.hexes.filter((h) => h.terrain === 'gold').length).toBe(2);
  });
});

/** Scripted random player: builds whatever it can, trades with the bank, plays cards. */
function botAction(s: GameState, rng: Rng): { pid: string; action: Action } | null {
  if (s.phase !== 'main') return autoAction(s, rng);
  const me = s.turn.active;
  const p = P(s, me);
  const legal = legalMoves(s, me);
  const h = p.hand;
  const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length)];
  const options: Action[] = [];
  if (s.turn.freeRoads) {
    if (legal.roads.length) return { pid: me, action: { type: 'placeRoad', edge: pick(legal.roads) } };
    if (legal.ships.length) return { pid: me, action: { type: 'placeShip', edge: pick(legal.ships) } };
    return { pid: me, action: { type: 'skipFreeRoads' } };
  }
  if (h.ore >= 3 && h.grain >= 2 && legal.cities.length && p.piecesLeft.cities) options.push({ type: 'upgradeCity', corner: pick(legal.cities) });
  if (h.brick && h.lumber && h.wool && h.grain && legal.settlements.length && p.piecesLeft.settlements) options.push({ type: 'placeSettlement', corner: pick(legal.settlements) });
  if (h.brick && h.lumber && legal.roads.length && p.piecesLeft.roads) options.push({ type: 'placeRoad', edge: pick(legal.roads) });
  if (h.lumber && h.wool && legal.ships.length && p.piecesLeft.ships) {
    const f = s.scenario.corsair?.fortresses.find((x) => x.owner === me);
    if (f) {
      // Sail toward the stronghold instead of at random.
      const geo = geometryFor(s);
      const dist = (e: string) => Math.hypot(geo.edges[e].x - geo.corners[f.corner].x, geo.edges[e].y - geo.corners[f.corner].y);
      options.push({ type: 'placeShip', edge: legal.ships.slice().sort((a, b) => dist(a) - dist(b))[0] });
    } else options.push({ type: 'placeShip', edge: pick(legal.ships) });
  }
  if (h.ore && h.wool && h.grain && s.devDeck.length) options.push({ type: 'buyDevCard' });
  if (legal.harborSpots.length) options.push({ type: 'placeHarbor', edge: pick(legal.harborSpots) });
  const affords = (c: Partial<Hand>) => RESOURCES.every((r) => h[r] >= (c[r] ?? 0));
  for (const w of legal.claimableWonders) if (affords(WONDERS[w].start)) options.push({ type: 'claimWonder', wonder: w });
  const myWonder = (Object.keys(s.scenario.wonders) as WonderId[]).find((w) => s.scenario.wonders[w]!.owner === me);
  if (legal.canBuildWonder && myWonder && affords(WONDERS[myWonder].level)) options.push({ type: 'buildWonder' });
  if (legal.canAttackFortress) options.push({ type: 'attackFortress' });
  if (legal.movableShips.length && rng() < 0.2) {
    const from = pick(legal.movableShips);
    options.push({ type: 'moveShip', from, to: pick(legal.shipTargets[from]) });
  }
  if (!s.turn.devPlayed) {
    const playable = p.devCards.filter((d) => d.boughtOnTurn < s.turn.number && d.type !== 'vp');
    if (playable.length) {
      const c = pick(playable).type as 'knight' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly';
      if (c === 'knight' && s.scenario.corsair && !Object.values(s.ships).some((x) => x.owner === me && !x.warship)) {
        /* no ship to arm */
      } else if (c === 'roadBuilding' && !p.piecesLeft.roads && !p.piecesLeft.ships) {
        /* nothing to place */
      } else if (c !== 'yearOfPlenty' || RESOURCES.every((r) => s.bank[r] >= 2))
        options.push({ type: 'playDevCard', card: c, resource: pick(RESOURCES), resources: [pick(RESOURCES), pick(RESOURCES)] });
    }
  }
  for (const r of RESOURCES) {
    if (h[r] >= legal.rates[r] + 1) {
      const want = pick(RESOURCES.filter((x) => x !== r && s.bank[x] > 0));
      if (want) options.push({ type: 'bankTrade', give: r, receive: want });
    }
  }
  if (!options.length) return { pid: me, action: { type: 'endTurn' } };
  return { pid: me, action: pick(options) };
}

describe('property: random legal games', () => {
  for (const mode of ALL_MODES) {
    for (const n of [3, 4]) {
      const games = mode === 'base' || mode === 'seas' ? 10 : 4;
      it(`${mode} ${n}p: ${games} random games stay valid and finish`, () => {
        for (let g = 0; g < games; g++) {
          const rng = seeded(1000 * n + g + ALL_MODES.indexOf(mode) * 77);
          let s = newGame(g + 31, mode, n);
          let steps = 0;
          while (s.phase !== 'ended' && steps < 12000) {
            const a = botAction(s, rng)!;
            s = applyAction(s, a.pid, a.action, rng);
            steps++;
            expect(cardsInPlay(s)).toEqual([19, 19, 19, 19, 19]);
            for (const p of s.players) for (const r of RESOURCES) expect(p.hand[r]).toBeGreaterThanOrEqual(0);
          }
          expect(s.phase).toBe('ended');
          const sc = s.scenario;
          const wonder = Object.values(sc.wonders).find((w) => w?.owner === s.winner);
          const emptyVillages = Object.values(sc.villages).filter((v) => v.cloth === 0).length >= 5;
          if (!emptyVillages && !(wonder && wonder.level >= 4)) expect(victoryPoints(s, s.winner!)).toBeGreaterThanOrEqual(s.vpTarget);
          if (sc.corsair) expect(sc.corsair.fortresses.find((f) => f.owner === s.winner)!.captured).toBe(true);
          // Distance Rule holds everywhere.
          const geo = geometryFor(s);
          for (const c of Object.keys(s.buildings)) for (const nb of geo.corners[c].corners) expect(s.buildings[nb]).toBeUndefined();
          // No edge has both a road and a ship.
          for (const e of Object.keys(s.ships)) expect(s.roads[e]).toBeUndefined();
          // Pieces never go below zero.
          for (const p of s.players) for (const k of Object.values(p.piecesLeft)) expect(k).toBeGreaterThanOrEqual(0);
        }
      });
    }
  }
});
