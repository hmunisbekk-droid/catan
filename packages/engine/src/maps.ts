import { DIRS, buildGeometry, hexCenter, hexDistance, hexId, isLand, isSea } from './geometry';
import type { Harbor, Hex, Mode, Resource, Rng, Terrain } from './types';
import { RESOURCES } from './types';

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Hexes of ring k around the origin, counterclockwise on screen, starting at the bottom-left corner. */
export function ring(k: number): [number, number][] {
  if (k === 0) return [[0, 0]];
  const out: [number, number][] = [];
  let q = DIRS[4][0] * k;
  let r = DIRS[4][1] * k;
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < k; j++) {
      out.push([q, r]);
      q += DIRS[i][0];
      r += DIRS[i][1];
    }
  }
  return out;
}

const rotate = <T>(a: T[], n: number) => a.slice(n).concat(a.slice(0, n));

/** Number tokens A–R, in alphabetical order (base rulebook variable set-up). */
export const ALPHA_TOKENS = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];

const BASE_TERRAIN: Terrain[] = [
  ...Array<Terrain>(4).fill('forest'),
  ...Array<Terrain>(4).fill('pasture'),
  ...Array<Terrain>(4).fill('fields'),
  ...Array<Terrain>(3).fill('hills'),
  ...Array<Terrain>(3).fill('mountains'),
  'desert',
];

const isRed = (n: number | null) => n === 6 || n === 8;

function neighbours(h: Hex, byId: Record<string, Hex>): Hex[] {
  return DIRS.map(([dq, dr]) => byId[hexId(h.q + dq, h.r + dr)]).filter(Boolean);
}

/** True when no two red numbers (6/8) are on adjacent hexes and no gold field has a red number. */
export function numbersValid(hexes: Hex[]): boolean {
  const byId = Object.fromEntries(hexes.map((h) => [h.id, h]));
  for (const h of hexes) {
    if (!isRed(h.number)) continue;
    if (h.terrain === 'gold') return false;
    if (neighbours(h, byId).some((n) => isRed(n.number))) return false;
  }
  return true;
}

/** Place shuffled tokens on the given hexes until the red-number rule holds. */
export function placeRandomNumbers(targets: Hex[], tokens: number[], all: Hex[], rng: Rng) {
  for (let attempt = 0; attempt < 5000; attempt++) {
    const t = shuffle(tokens, rng);
    targets.forEach((h, i) => (h.number = t[i]));
    if (numbersValid(all)) return;
  }
  throw new Error('Could not place number tokens');
}

/** Main 19-hex island (radius 2) with variable set-up. */
function mainIsland(tokenMethod: 'alphabetical' | 'random', rng: Rng): Hex[] {
  const terrain = shuffle(BASE_TERRAIN, rng);
  const hexes: Hex[] = [];
  let i = 0;
  for (let k = 0; k <= 2; k++) {
    for (const [q, r] of ring(k)) {
      hexes.push({ id: hexId(q, r), q, r, terrain: terrain[i++], number: null, island: 0 });
    }
  }
  const land = hexes.filter((h) => h.terrain !== 'desert');
  if (tokenMethod === 'alphabetical') {
    // Start at a random corner of the outer ring and spiral counterclockwise toward the centre.
    const start = Math.floor(rng() * 6);
    const order = [...rotate(ring(2), start * 2), ...rotate(ring(1), start), ...ring(0)].map(([q, r]) => hexId(q, r));
    const byId = Object.fromEntries(hexes.map((h) => [h.id, h]));
    let t = 0;
    for (const id of order) {
      const h = byId[id];
      if (h.terrain === 'desert') continue;
      h.number = ALPHA_TOKENS[t++];
    }
  } else {
    placeRandomNumbers(land, ALPHA_TOKENS, hexes, rng);
  }
  return hexes;
}

/** Coastal edges between the main island and the sea, sorted around the island. */
function perimeterEdges(hexes: Hex[]): string[] {
  const geo = buildGeometry(hexes);
  const coastal = Object.values(geo.edges).filter((e) => {
    const hs = e.hexes.map((id) => geo.hexes[id]);
    return hs.some((h) => isLand(h) && h.island === 0) && hs.some(isSea);
  });
  coastal.sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
  return coastal.map((e) => e.id);
}

/** 9 harbors (4 generic, one 2:1 per resource) spaced evenly around the main island. */
export function placeHarbors(hexes: Hex[], rng: Rng): Harbor[] {
  const edges = perimeterEdges(hexes);
  const types = shuffle<Resource | 'any'>(['any', 'any', 'any', 'any', ...RESOURCES], rng);
  const offset = Math.floor(rng() * edges.length);
  const step = edges.length / 9;
  return types.map((type, i) => ({ type, edge: edges[(offset + Math.round(i * step)) % edges.length] }));
}

function seaRing(hexes: Hex[], k: number) {
  for (const [q, r] of ring(k)) hexes.push({ id: hexId(q, r), q, r, terrain: 'sea', number: null, island: null });
}

export interface GeneratedMap {
  hexes: Hex[];
  harbors: Harbor[];
  robberHex: string | null;
  pirateHex: string | null;
  vpTarget: number;
}

export function generateMap(mode: Mode, tokenMethod: 'alphabetical' | 'random', rng: Rng): GeneratedMap {
  if (mode === 'base') {
    const hexes = mainIsland(tokenMethod, rng);
    seaRing(hexes, 3);
    const desert = hexes.find((h) => h.terrain === 'desert')!;
    return { hexes, harbors: placeHarbors(hexes, rng), robberHex: desert.id, pirateHex: null, vpTarget: 10 };
  }
  return archipelago(tokenMethod, rng);
}

/**
 * "High Seas" — an original map for the sea rules: the 19-hex home island,
 * three 3-hex outer islands with 2 gold fields among them, and open sea
 * between. Outer islands are reached by ship and give +2 VP for each
 * player's first settlement there.
 */
function archipelago(tokenMethod: 'alphabetical' | 'random', rng: Rng): GeneratedMap {
  const hexes = mainIsland(tokenMethod, rng);
  const rot = (q: number, r: number): [number, number] => [-r, q + r]; // 60° turn
  const base: [number, number][] = [[4, 0], [5, 0], [4, 1]];
  const islands: [number, number][][] = [];
  let cur = base;
  const turnBy = Math.floor(rng() * 2); // 0: islands E/NW/SW, 1: rotated by 60°
  for (let t = 0; t < turnBy; t++) cur = cur.map(([q, r]) => rot(q, r));
  for (let i = 0; i < 3; i++) {
    islands.push(cur);
    cur = cur.map(([q, r]) => rot(...rot(q, r)));
  }
  const smallTerrain = shuffle<Terrain>(
    ['gold', 'gold', 'hills', 'hills', 'mountains', 'mountains', 'forest', 'fields', 'pasture'],
    rng,
  );
  const small: Hex[] = [];
  let ti = 0;
  islands.forEach((isl, idx) => {
    for (const [q, r] of isl) {
      const h: Hex = { id: hexId(q, r), q, r, terrain: smallTerrain[ti++], number: null, island: idx + 1 };
      small.push(h);
      hexes.push(h);
    }
  });
  // Sea: everything within distance 3, plus one hex of sea around each outer island.
  const have = new Set(hexes.map((h) => h.id));
  const addSea = (q: number, r: number) => {
    const id = hexId(q, r);
    if (have.has(id)) return;
    have.add(id);
    hexes.push({ id, q, r, terrain: 'sea', number: null, island: null });
  };
  for (let k = 3; k <= 3; k++) for (const [q, r] of ring(k)) addSea(q, r);
  for (const h of small) for (const [dq, dr] of DIRS) addSea(h.q + dq, h.r + dr);
  // Fill single-hex holes so the sea is contiguous between islands.
  for (const h of hexes.slice()) {
    if (h.terrain !== 'sea') continue;
    for (const [dq, dr] of DIRS) {
      const q = h.q + dq;
      const r = h.r + dr;
      if (hexDistance(q, r) <= 4) addSea(q, r);
    }
  }
  placeRandomNumbers(small, [3, 4, 5, 6, 8, 9, 10, 11, 12], hexes, rng);
  const desert = hexes.find((h) => h.terrain === 'desert')!;
  // The pirate starts on the open sea, far from the home island.
  const seaFar = hexes
    .filter((h) => h.terrain === 'sea')
    .sort((a, b) => {
      const ca = hexCenter(a.q, a.r);
      const cb = hexCenter(b.q, b.r);
      return Math.hypot(cb.x, cb.y) - Math.hypot(ca.x, ca.y);
    });
  return {
    hexes,
    harbors: placeHarbors(hexes, rng),
    robberHex: desert.id,
    pirateHex: seaFar[0].id,
    vpTarget: 13,
  };
}
