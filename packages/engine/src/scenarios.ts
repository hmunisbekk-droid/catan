import { DIRS, buildGeometry, hexCenter, hexDistance, hexId, isLand, isSea } from './geometry';
import { ALPHA_TOKENS, generateMap, ring, shuffle } from './maps';
import { RESOURCES, type Hand, type Harbor, type Hex, type Mode, type Resource, type Rng, type ScenarioState, type SeaItem, type Terrain, type WonderId } from './types';

/**
 * Scenario maps. Every map here is an original design, generated fresh for
 * each game (the rulebook's printed maps are not reproduced). Each scenario
 * module = a generator + the ScenarioState flags the rules engine reads.
 */

type Cell = [number, number];

export interface ScenarioMap {
  hexes: Hex[];
  harbors: Harbor[];
  robberHex: string | null;
  pirateHex: string | null;
  vpTarget: number;
  scenario: ScenarioState;
  /** Pieces on the board before set-up, by seat (Corsair Strongholds). */
  preplaced?: { buildings: { seat: number; corner: string }[]; ships: { seat: number; edge: string }[] };
}

export function baseScenario(): ScenarioState {
  return {
    setupRegions: null,
    noSettleRegions: [],
    homeMode: 'fixed',
    regionBonus: 0,
    setupRounds: 2,
    resourceRound: 1,
    noLongest: false,
    noArmy: false,
    hasRobber: true,
    hasPirate: false,
    numberedOnly: false,
    robberBanned: [],
    fog: null,
    seaItems: {},
    villages: {},
    clothSupply: 0,
    markers: { wall: [], bridge: [], noSetup: [] },
    wonders: {},
    corsair: null,
  };
}

// ------------------------------------------------------------------ wonders

export const WONDERS: Record<WonderId, { name: string; requirement: string; start: Partial<Hand>; level: Partial<Hand> }> = {
  wall: { name: 'Sea Wall', requirement: 'A settlement or city on a wall marker', start: { brick: 2, ore: 1 }, level: { brick: 2, ore: 1, grain: 1, wool: 1 } },
  bridge: { name: 'Grand Bridge', requirement: 'A settlement or city on a bridge marker', start: { lumber: 2, brick: 1 }, level: { lumber: 2, brick: 1, ore: 1, grain: 1 } },
  theater: { name: 'Theater', requirement: '2 cities', start: { wool: 2, grain: 1 }, level: { wool: 2, grain: 1, ore: 1, lumber: 1 } },
  monument: { name: 'Monument', requirement: 'A city on a harbor and a route of 5+', start: { ore: 2, brick: 1 }, level: { ore: 2, brick: 1, grain: 1, wool: 1 } },
  castle: { name: 'Castle', requirement: '1 city and 6+ VP', start: { ore: 1, grain: 1, wool: 1 }, level: { ore: 2, grain: 1, wool: 1, lumber: 1 } },
};
export const WONDER_LEVELS = 4;

// ------------------------------------------------------------------ modes

export interface ModeInfo {
  id: Mode;
  name: string;
  vpTarget: number;
  description: string;
  rules: string[];
}

export const MODES: ModeInfo[] = [
  {
    id: 'base', name: 'Classic', vpTarget: 10,
    description: 'The 19-hex island. Build roads, settlements and cities; first to 10 VP wins.',
    rules: ['Base rules only.'],
  },
  {
    id: 'seas', name: 'High Seas', vpTarget: 13,
    description: 'A home island and three outer islands. Ships, pirate, gold fields; +2 VP for your first settlement on each outer island.',
    rules: ['Start on the home island.', '+2 VP for your first settlement on each outer island.'],
  },
  {
    id: 'isles', name: 'Scattered Isles', vpTarget: 13,
    description: 'Four islands of equal size. Your start islands are home; +2 VP for your first settlement on each other island.',
    rules: ['Set-up anywhere: the islands you start on become your home islands.', '+2 VP for your first settlement on each island that is not one of your home islands.', 'Forest and pasture never carry 2, 3, 11 or 12. The robber starts on a 12.'],
  },
  {
    id: 'fog', name: 'Fog Banks', vpTarget: 12,
    description: 'Two home islands; the east is hidden in fog. Building next to fog reveals land or sea, and new land pays you a resource.',
    rules: ['Start on the two home islands.', 'Placing a road or ship touching a fog space reveals it from a hidden stack.', 'Revealed land gets a random number and gives you 1 resource of its kind (gold: your choice). Revealed sea gives nothing.', 'When the stack runs out, remaining fog stays fog.'],
  },
  {
    id: 'sands', name: 'Across the Sands', vpTarget: 14,
    description: 'A desert strip cuts off the far end of the home island. +2 VP for your first settlement beyond the desert and on each small island.',
    rules: ['Start on the home region.', '+2 VP for your first settlement in each other region: the land beyond the desert and each small island.', 'No adjacent 6/8; no 6/8 on gold.'],
  },
  {
    id: 'tribe', name: 'The Lost Coast', vpTarget: 13,
    description: 'Lost tribes live on unnumbered outer land. Sail to collect VP tokens, development cards and harbors floating at sea.',
    rules: ['Settlements only next to a numbered hex; the robber only on numbered hexes.', 'Sea edges hold VP tokens (1 VP), face-down development cards (usable from next turn) and harbors.', 'Build or move a ship onto an item to take it. Place a harbor next to your own coastal settlement, not touching another harbor; keep it until a spot exists.'],
  },
  {
    id: 'weavers', name: "Weavers' Villages", vpTarget: 14,
    description: 'Villages on the small islands trade cloth. Every 2 cloth is 1 VP. The game also ends when 5 villages run dry.',
    rules: ['Set-up: 2 settlements with no resources, then a 3rd that pays resources.', 'No settlements on the small islands; the robber may not go there. No Longest Route.', 'Reach a village with your roads/ships: take 1 cloth. When its number rolls, everyone trading with it takes 1 cloth.', 'Ships on your route to a village cannot move.', 'You may only move the pirate once you trade with a village; it can steal a resource or a cloth.', 'Win with 14 VP on your turn, or when 5+ villages are empty at the end of a turn: most VP wins (ties: most cloth).'],
  },
  {
    id: 'corsairs', name: 'Corsair Strongholds', vpTarget: 10,
    description: 'A pirate fleet circles your island. Arm warships, sail one line to your landing spot and storm your corsair stronghold.',
    rules: ['No robber, Longest Route or Largest Army. 3 players: no VP cards; 4 players: VP cards act as Knights.', 'Each player starts with a settlement and ship, then places 2 settlements.', 'After each roll the pirate fleet sails by the lower die and attacks players with buildings next to it: more warships than the die = take 1 resource; fewer = lose 1 resource + 1 per city.', 'On a 7: discard, then steal 1 card from any player.', 'Ships in corsair waters form one unbranched line, each ship closer to your landing spot, then to your stronghold.', 'A Knight turns your ship nearest your start into a warship.', 'With a ship at your stronghold, attack at the end of your turn: roll a die; more warships removes a lair, fewer loses 2 ships, equal loses 1. 3 lairs gone = it becomes your settlement.', 'Win by capturing your stronghold with 10+ VP.'],
  },
  {
    id: 'wonders', name: 'Grand Works', vpTarget: 10,
    description: 'Claim one of five wonders and build it up. Finish it first — or reach 10 VP with the highest wonder.',
    rules: ['No pirate. The robber starts on a desert.', 'No set-up settlements on wall, bridge or X markers.', '+1 VP for your first settlement on each small island.', 'Claim a wonder whose requirement you meet (one each), paying its start cost. Then build its 4 levels, as many per turn as you can pay.', 'Win by finishing level 4, or with 10+ VP and the highest wonder level.'],
  },
  {
    id: 'uncharted', name: 'Uncharted', vpTarget: 12,
    description: 'A fully random archipelago. Your start islands are home; +1 VP for your first settlement on each other island.',
    rules: ['Everything random: islands, terrain, numbers and harbors.', '+1 VP for your first settlement on each island that is not one of your home islands.'],
  },
];

// ------------------------------------------------------------------ toolkit

const nbrs = (q: number, r: number): Cell[] => DIRS.map(([dq, dr]) => [q + dq, r + dr]);
const xOf = ([q, r]: Cell) => hexCenter(q, r).x;

class Builder {
  land = new Map<string, Hex>();
  constructor(public rng: Rng) {}

  pick<T>(a: T[]): T {
    return a[Math.floor(this.rng() * a.length)];
  }

  /** Random island of `size` cells keeping one hex of sea to every other island. */
  grow(seed: Cell, size: number, region: number, bound: (c: Cell) => boolean): Cell[] | null {
    const ok = (c: Cell) =>
      bound(c) && !this.land.has(hexId(...c)) && nbrs(...c).every(([a, b]) => {
        const h = this.land.get(hexId(a, b));
        return !h || h.island === region;
      });
    if (!ok(seed)) return null;
    const cells: Cell[] = [seed];
    const set = new Set([hexId(...seed)]);
    while (cells.length < size) {
      const cand: Cell[] = [];
      for (const c of cells) for (const n of nbrs(...c)) if (!set.has(hexId(...n)) && ok(n)) cand.push(n);
      if (!cand.length) return null;
      const n = this.pick(cand);
      set.add(hexId(...n));
      cells.push(n);
    }
    return cells;
  }

  add(cells: Cell[], region: number | null, terrain: Terrain = 'desert'): Hex[] {
    return cells.map(([q, r]) => {
      const h: Hex = { id: hexId(q, r), q, r, terrain, number: null, island: region };
      this.land.set(h.id, h);
      return h;
    });
  }

  growAdd(size: number, region: number, seeds: () => Cell, bound: (c: Cell) => boolean): Hex[] {
    for (let t = 0; t < 400; t++) {
      const cells = this.grow(seeds(), size, region, bound);
      if (cells) return this.add(cells, region);
    }
    throw new Error('Could not grow island');
  }

  /** Land plus sea within `dist` of land, with small holes filled. */
  finish(dist = 2): Hex[] {
    const all = new Map(this.land);
    const addSea = (q: number, r: number) => {
      const id = hexId(q, r);
      if (!all.has(id)) all.set(id, { id, q, r, terrain: 'sea', number: null, island: null });
    };
    for (const h of this.land.values()) {
      for (let dq = -dist; dq <= dist; dq++)
        for (let dr = -dist; dr <= dist; dr++) if (hexDistance(dq, dr) <= dist) addSea(h.q + dq, h.r + dr);
    }
    for (let pass = 0; pass < 3; pass++) {
      const add: Cell[] = [];
      for (const h of all.values())
        for (const [q, r] of nbrs(h.q, h.r))
          if (!all.has(hexId(q, r)) && nbrs(q, r).filter(([a, b]) => all.has(hexId(a, b))).length >= 4) add.push([q, r]);
      for (const [q, r] of add) addSea(q, r);
    }
    return [...all.values()];
  }
}

function terrainBag(n: number, rng: Rng, extras: Partial<Record<Terrain, number>> = {}): Terrain[] {
  const out: Terrain[] = [];
  for (const [t, k] of Object.entries(extras)) for (let i = 0; i < (k ?? 0); i++) out.push(t as Terrain);
  const cycle: Terrain[] = ['forest', 'pasture', 'fields', 'hills', 'mountains'];
  let i = 0;
  while (out.length < n) out.push(cycle[i++ % 5]);
  return shuffle(out.slice(0, n), rng);
}

function tokenPool(n: number, rng: Rng): number[] {
  const out: number[] = [];
  while (out.length < n) out.push(...shuffle(ALPHA_TOKENS, rng));
  return out.slice(0, n);
}

const isRed = (n: number | null) => n === 6 || n === 8;

/** Random numbers on `targets` until: no red on gold, no adjacent reds (unless allowed), and the ban holds. */
function numberize(targets: Hex[], all: Hex[], rng: Rng, opts: { ban?: (h: Hex, n: number) => boolean; allowAdjacentRed?: boolean } = {}) {
  const byId = new Map(all.map((h) => [h.id, h]));
  const pool = tokenPool(targets.length, rng);
  for (let attempt = 0; attempt < 20000; attempt++) {
    const t = shuffle(pool, rng);
    targets.forEach((h, i) => (h.number = t[i]));
    const bad = targets.some((h) => {
      if (opts.ban?.(h, h.number!)) return true;
      if (!isRed(h.number)) return false;
      if (h.terrain === 'gold') return true;
      return !opts.allowAdjacentRed && nbrs(h.q, h.r).some(([q, r]) => isRed(byId.get(hexId(q, r))?.number ?? null));
    });
    if (!bad) return;
  }
  throw new Error('Could not place numbers');
}

function terrainize(hexes: Hex[], rng: Rng, extras: Partial<Record<Terrain, number>> = {}) {
  const bag = terrainBag(hexes.length, rng, extras);
  hexes.forEach((h, i) => (h.terrain = bag[i]));
}

function harborTypes(n: number, rng: Rng): (Resource | 'any')[] {
  const base: (Resource | 'any')[] = [...RESOURCES, 'any', 'any', 'any', 'any'];
  const out: (Resource | 'any')[] = [];
  while (out.length < n) out.push(...shuffle(base, rng));
  return shuffle(out.slice(0, n), rng);
}

/** Harbors on coastal edges of the given regions; no two harbors share a corner. */
function coastalHarbors(hexes: Hex[], regions: number[] | null, count: number, rng: Rng): Harbor[] {
  const geo = buildGeometry(hexes);
  const cands = shuffle(
    Object.values(geo.edges).filter((e) => {
      const hs = e.hexes.map((h) => geo.hexes[h]);
      return hs.length === 2 && hs.some(isSea) && hs.some((h) => isLand(h) && (regions === null || regions.includes(h.island ?? -99)));
    }),
    rng,
  );
  const used = new Set<string>();
  const types = harborTypes(count, rng);
  const out: Harbor[] = [];
  for (const e of cands) {
    if (out.length >= count) break;
    if (e.corners.some((c) => used.has(c))) continue;
    e.corners.forEach((c) => used.add(c));
    out.push({ edge: e.id, type: types[out.length] });
  }
  return out;
}

function randomSea(hexes: Hex[], rng: Rng, far = false): string {
  const sea = hexes.filter(isSea);
  const byId = new Map(hexes.map((h) => [h.id, h]));
  const open = sea.filter((h) => nbrs(h.q, h.r).every(([q, r]) => !isLand(byId.get(hexId(q, r)))));
  const pool = open.length ? open : sea;
  if (far) return pool.sort((a, b) => hexDistance(b.q, b.r) - hexDistance(a.q, a.r))[0].id;
  return pool[Math.floor(rng() * pool.length)].id;
}

const within = (R: number) => ([q, r]: Cell) => hexDistance(q, r) <= R;
const randomCell = (b: Builder, R: number) => (): Cell => {
  for (;;) {
    const q = Math.floor(b.rng() * (2 * R + 1)) - R;
    const r = Math.floor(b.rng() * (2 * R + 1)) - R;
    if (hexDistance(q, r) <= R) return [q, r];
  }
};

// ------------------------------------------------------------------ generators

export function generateScenario(mode: Mode, players: number, tokenMethod: 'alphabetical' | 'random', rng: Rng): ScenarioMap {
  for (let attempt = 0; ; attempt++) {
    try {
      return generate(mode, players, tokenMethod, rng);
    } catch (e) {
      if (attempt > 50) throw e;
    }
  }
}

function generate(mode: Mode, players: number, tokenMethod: 'alphabetical' | 'random', rng: Rng): ScenarioMap {
  const sc = baseScenario();
  switch (mode) {
    case 'base': {
      const m = generateMap('base', tokenMethod, rng);
      return { ...m, scenario: sc };
    }
    case 'seas': {
      const m = generateMap('seas', tokenMethod, rng);
      return { ...m, scenario: { ...sc, hasPirate: true, setupRegions: [0], regionBonus: 2 } };
    }
    case 'isles':
      return isles(rng, sc);
    case 'fog':
      return fog(rng, sc);
    case 'sands':
      return sands(rng, sc);
    case 'tribe':
      return tribe(rng, sc);
    case 'weavers':
      return weavers(rng, sc);
    case 'corsairs':
      return corsairs(players, rng, sc);
    case 'wonders':
      return wonders(rng, sc);
    case 'uncharted':
      return uncharted(rng, sc);
  }
}

function isles(rng: Rng, sc: ScenarioState): ScenarioMap {
  const b = new Builder(rng);
  const seeds: Cell[] = [[-4, 1], [1, -4], [4, -1], [-1, 4]];
  const land: Hex[] = [];
  seeds.forEach((seed, i) =>
    land.push(...b.growAdd(7, i, () => (b.grow(seed, 1, i, within(5)) ? seed : nbrs(...seed)[Math.floor(rng() * 6)]), within(5))),
  );
  terrainize(land, rng, { desert: 1 });
  const hexes = b.finish();
  const low = [2, 3, 11, 12];
  numberize(land.filter((h) => h.terrain !== 'desert'), hexes, rng, {
    ban: (h, n) => (h.terrain === 'forest' || h.terrain === 'pasture') && low.includes(n),
  });
  const twelve = land.find((h) => h.number === 12) ?? land.find((h) => h.terrain === 'desert')!;
  return {
    hexes, harbors: coastalHarbors(hexes, null, 8, rng), robberHex: twelve.id, pirateHex: randomSea(hexes, rng), vpTarget: 13,
    scenario: { ...sc, hasPirate: true, homeMode: 'perPlayer', regionBonus: 2 },
  };
}

function fog(rng: Rng, sc: ScenarioState): ScenarioMap {
  const b = new Builder(rng);
  const west = (c: Cell) => within(5)(c) && xOf(c) < -0.5;
  const home = [...b.growAdd(9, 0, () => [-4, 1], west), ...b.growAdd(8, 1, randomCell(b, 5), west)];
  terrainize(home, rng);
  // Fog: the eastern half, one sea hex away from the home islands.
  const fogCells: Cell[] = [];
  for (let q = -5; q <= 5; q++)
    for (let r = -5; r <= 5; r++) {
      const c: Cell = [q, r];
      if (!within(4)(c) || xOf(c) < 1 || b.land.has(hexId(q, r))) continue;
      if (nbrs(q, r).some(([a, bb]) => b.land.has(hexId(a, bb)))) continue;
      fogCells.push(c);
    }
  const fogHexes = b.add(fogCells, null, 'fog');
  const hexes = b.finish(1);
  numberize(home, hexes, rng);
  const landCount = Math.round(fogHexes.length * 0.55);
  const stackLand = terrainBag(landCount, rng, { gold: 2, desert: 1 });
  const stack = shuffle<Terrain>([...stackLand, ...Array<Terrain>(fogHexes.length - landCount).fill('sea')], rng);
  const discs = tokenPool(landCount - 1, rng);
  const twelve = home.find((h) => h.number === 12) ?? home.find((h) => h.number === 2) ?? home[0];
  return {
    hexes, harbors: coastalHarbors(hexes, [0, 1], 5, rng), robberHex: twelve.id, pirateHex: randomSea(hexes, rng), vpTarget: 12,
    scenario: { ...sc, hasPirate: true, setupRegions: [0, 1], fog: { stack, discs } },
  };
}

function sands(rng: Rng, sc: ScenarioState): ScenarioMap {
  const b = new Builder(rng);
  const mainCells: Cell[] = [];
  for (let k = 0; k <= 2; k++) for (const [q, r] of ring(k)) mainCells.push([q - 2, r]);
  const main = b.add(mainCells, 0);
  terrainize(main, rng, { desert: 1 });
  b.add([[1, -3], [1, -2], [1, -1]], -1, 'desert'); // the desert strip
  const beyond = b.add([[2, -4], [2, -3], [2, -2], [3, -4]], 1);
  const small = [...b.growAdd(3, 2, randomCell(b, 5), within(5)), ...b.growAdd(3, 3, randomCell(b, 5), within(5))];
  terrainize([...beyond, ...small], rng, { gold: 2 });
  const hexes = b.finish();
  numberize([...main.filter((h) => h.terrain !== 'desert'), ...beyond, ...small], hexes, rng);
  return {
    hexes, harbors: coastalHarbors(hexes, [0], 7, rng), robberHex: main.find((h) => h.terrain === 'desert')!.id,
    pirateHex: randomSea(hexes, rng, true), vpTarget: 14,
    scenario: { ...sc, hasPirate: true, setupRegions: [0], regionBonus: 2 },
  };
}

function tribe(rng: Rng, sc: ScenarioState): ScenarioMap {
  const b = new Builder(rng);
  const mainCells: Cell[] = [];
  for (let k = 0; k <= 2; k++) mainCells.push(...ring(k));
  const main = b.add(mainCells, 0);
  terrainize(main, rng, { desert: 1 });
  const outer = (c: Cell) => within(5)(c) && hexDistance(...c) >= 4;
  const tribes: Hex[][] = [];
  for (let i = 1; i <= 5; i++) tribes.push(b.growAdd(2 + Math.floor(rng() * 2), i, randomCell(b, 5), outer));
  terrainize(tribes.flat(), rng);
  const hexes = b.finish();
  const numbered = [...main.filter((h) => h.terrain !== 'desert'), ...tribes.map((t) => t[0])];
  numberize(numbered, hexes, rng);
  // Items on open-sea edges, away from the home island, no two touching.
  const geo = buildGeometry(hexes);
  const cands = shuffle(
    Object.values(geo.edges).filter((e) => e.hexes.length === 2 && e.hexes.every((h) => isSea(geo.hexes[h]) && hexDistance(geo.hexes[h].q, geo.hexes[h].r) >= 3)),
    rng,
  );
  const items: SeaItem[] = [
    ...Array.from({ length: 8 }, () => ({ kind: 'vp' }) as SeaItem),
    ...Array.from({ length: 4 }, () => ({ kind: 'dev' }) as SeaItem),
    ...(['any', 'any', ...shuffle(RESOURCES, rng).slice(0, 4)] as (Resource | 'any')[]).map((h) => ({ kind: 'harbor', harbor: h }) as SeaItem),
  ];
  const seaItems: Record<string, SeaItem> = {};
  const used = new Set<string>();
  const order = shuffle(items, rng);
  for (const e of cands) {
    if (!order.length) break;
    if (e.corners.some((c) => used.has(c) || geo.corners[c].corners.some((n) => used.has(n)))) continue;
    e.corners.forEach((c) => used.add(c));
    seaItems[e.id] = order.pop()!;
  }
  return {
    hexes, harbors: [], robberHex: main.find((h) => h.terrain === 'desert')!.id, pirateHex: randomSea(hexes, rng, true), vpTarget: 13,
    scenario: { ...sc, hasPirate: true, setupRegions: [0], numberedOnly: true, seaItems },
  };
}

function weavers(rng: Rng, sc: ScenarioState): ScenarioMap {
  const b = new Builder(rng);
  const large = [
    ...b.growAdd(11, 0, () => [-4, 1], (c) => within(5)(c) && xOf(c) < -2),
    ...b.growAdd(11, 1, () => [4, -1], (c) => within(5)(c) && xOf(c) > 2),
  ];
  terrainize(large, rng);
  const middle = (c: Cell) => within(5)(c) && Math.abs(xOf(c)) < 2.7;
  const villages: Hex[] = [];
  for (let i = 2; i <= 5; i++) villages.push(...b.growAdd(2, i, randomCell(b, 5), middle));
  villages.forEach((h) => (h.terrain = 'village'));
  const hexes = b.finish();
  numberize([...large, ...villages], hexes, rng);
  const twelve = large.find((h) => h.number === 12) ?? large[0];
  return {
    hexes, harbors: coastalHarbors(hexes, [0, 1], 6, rng), robberHex: twelve.id, pirateHex: randomSea(hexes, rng), vpTarget: 14,
    scenario: {
      ...sc, hasPirate: true, setupRegions: [0, 1], noSettleRegions: [2, 3, 4, 5], setupRounds: 3, resourceRound: 2, noLongest: true,
      robberBanned: villages.map((h) => h.id),
      villages: Object.fromEntries(villages.map((h) => [h.id, { cloth: 5, relations: [] }])),
      clothSupply: 10,
    },
  };
}

function corsairs(players: number, rng: Rng, sc: ScenarioState): ScenarioMap {
  const b = new Builder(rng);
  const C: Cell = [3, 0];
  const mainCells: Cell[] = [];
  for (let k = 0; k <= 2; k++) for (const [q, r] of ring(k)) mainCells.push([q + C[0], r + C[1]]);
  const main = b.add(mainCells, 0);
  terrainize(main, rng, { desert: 1 });
  // One rocky islet per player on the western ring, evenly spaced: the corsair strongholds.
  const cx = hexCenter(...C).x;
  const westRing = ring(4)
    .map(([q, r]): Cell => [q + C[0], r + C[1]])
    .filter((c) => xOf(c) < cx - 3)
    .sort((p1, p2) => hexCenter(...p1).y - hexCenter(...p2).y);
  const gap = (westRing.length - 1) / Math.max(1, players - 1);
  const islets = Array.from({ length: players }, (_, k) => b.add([westRing[Math.round(k * gap)]], k + 1));
  terrainize(islets.flat(), rng);
  const hexes = b.finish();
  numberize([...main.filter((h) => h.terrain !== 'desert'), ...islets.flat()], hexes, rng);
  const geo = buildGeometry(hexes);
  const mainIds = new Set(main.map((h) => h.id));
  const centre = hexCenter(...C);
  const far = (id: string) => Math.hypot(geo.corners[id].x - centre.x, geo.corners[id].y - centre.y);

  // Pre-placed settlement + ship per seat on the west coast, top to bottom.
  const westCoast = Object.values(geo.corners)
    .filter((c) => c.hexes.some((h) => mainIds.has(h)) && c.hexes.some((h) => isSea(geo.hexes[h])) && c.x < cx - 1)
    .sort((p1, p2) => p1.y - p2.y);
  const chosen: string[] = [];
  const step = (westCoast.length - 1) / Math.max(1, players - 1);
  for (let k = 0; k < players; k++) {
    let i = Math.round(k * step);
    while (i < westCoast.length && chosen.some((c) => c === westCoast[i].id || geo.corners[c].corners.includes(westCoast[i].id))) i++;
    if (i >= westCoast.length) throw new Error('no start corner');
    chosen.push(westCoast[i].id);
  }
  const ships = chosen.map((c, seat) => {
    const e = geo.corners[c].edges
      .filter((x) => geo.edges[x].hexes.some((h) => isSea(geo.hexes[h])))
      .sort((p1, p2) => geo.edges[p1].x - geo.edges[p2].x)[0];
    return { seat, edge: e };
  });
  // Seat k (top to bottom) faces islet k (top to bottom). Land on the inner corner, storm the outer one.
  const fortresses = islets.map(([h], k) => {
    const cs = geo.hexCorners[h.id].slice().sort((c1, c2) => far(c1) - far(c2));
    return { owner: String(k), corner: cs[cs.length - 1], beachhead: cs[0], lairs: 3, captured: false };
  });

  const path = ring(3).map(([q, r]) => hexId(q + C[0], r + C[1])).filter((id) => geo.hexes[id] && isSea(geo.hexes[id]));
  const waters = hexes
    .filter((h) => (isSea(h) && main.every((m) => hexDistance(h.q - m.q, h.r - m.r) >= 2)) || islets.flat().includes(h))
    .map((h) => h.id);
  return {
    hexes, harbors: coastalHarbors(hexes, [0], 6, rng), robberHex: null, pirateHex: path[0], vpTarget: 10,
    scenario: {
      ...sc, hasRobber: false, hasPirate: false, noLongest: true, noArmy: true, setupRegions: [0],
      corsair: { path, pos: 0, active: true, waters, fortresses },
    },
    preplaced: { buildings: chosen.map((corner, seat) => ({ seat, corner })), ships },
  };
}

function wonders(rng: Rng, sc: ScenarioState): ScenarioMap {
  const b = new Builder(rng);
  const mainCells: Cell[] = [];
  for (let k = 0; k <= 2; k++) mainCells.push(...ring(k));
  const main = b.add(mainCells, 0);
  terrainize(main, rng, { desert: 2 });
  const small: Hex[] = [];
  for (let i = 1; i <= 3; i++) small.push(...b.growAdd(3, i, randomCell(b, 5), (c) => within(5)(c) && hexDistance(...c) >= 4));
  terrainize(small, rng, { gold: 1 });
  const hexes = b.finish();
  const deserts = main.filter((h) => h.terrain === 'desert');
  const nextToDesert = new Set(deserts.flatMap((d) => nbrs(d.q, d.r).map(([q, r]) => hexId(q, r))));
  numberize([...main.filter((h) => h.terrain !== 'desert'), ...small], hexes, rng, { ban: (h, n) => nextToDesert.has(h.id) && isRed(n) });
  const geo = buildGeometry(hexes);
  const mainIds = new Set(main.map((h) => h.id));
  const taken = new Set<string>();
  const take = (cands: string[], n: number) => {
    const out: string[] = [];
    for (const c of shuffle(cands, rng)) {
      if (out.length >= n) break;
      if (taken.has(c) || geo.corners[c].corners.some((x) => taken.has(x))) continue;
      taken.add(c);
      out.push(c);
    }
    return out;
  };
  const wall = take([...new Set(deserts.flatMap((d) => geo.hexCorners[d.id]))], 5);
  const coastal = Object.values(geo.corners)
    .filter((c) => c.hexes.some((h) => mainIds.has(h)) && c.hexes.some((h) => isSea(geo.hexes[h])))
    .map((c) => c.id);
  const bridge = take(coastal, 2);
  const noSetup = take(Object.values(geo.corners).filter((c) => c.hexes.some((h) => mainIds.has(h))).map((c) => c.id), 4);
  return {
    hexes, harbors: coastalHarbors(hexes, [0], 7, rng), robberHex: deserts[0].id, pirateHex: null, vpTarget: 10,
    scenario: {
      ...sc, setupRegions: [0], regionBonus: 1,
      markers: { wall, bridge, noSetup },
      wonders: Object.fromEntries((Object.keys(WONDERS) as WonderId[]).map((w) => [w, { owner: null, level: 0 }])),
    },
  };
}

function uncharted(rng: Rng, sc: ScenarioState): ScenarioMap {
  const b = new Builder(rng);
  const land: Hex[] = [];
  shuffle([8, 7, 6, 5, 4], rng).forEach((size, i) => land.push(...b.growAdd(size, i, randomCell(b, 4), within(4))));
  terrainize(land, rng, { gold: 2, desert: 2 });
  const hexes = b.finish();
  numberize(land.filter((h) => h.terrain !== 'desert'), hexes, rng);
  return {
    hexes, harbors: coastalHarbors(hexes, null, 8, rng), robberHex: land.find((h) => h.terrain === 'desert')!.id,
    pirateHex: randomSea(hexes, rng), vpTarget: 12,
    scenario: { ...sc, hasPirate: true, homeMode: 'perPlayer', regionBonus: 1 },
  };
}
