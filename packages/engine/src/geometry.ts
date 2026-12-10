import type { Hex } from './types';

/**
 * Pointy-top axial hex grid. Every intersection is the north (N) corner or
 * the south (S) corner of exactly one hex, so corner ids are stable and
 * derived from coordinates: "q,r,N" / "q,r,S". An edge id is its two corner
 * ids sorted and joined with "|".
 */
export const SQRT3 = Math.sqrt(3);

export const DIRS: [number, number][] = [
  [1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1],
];

export const hexId = (q: number, r: number) => `${q},${r}`;
export const parseHexId = (id: string): [number, number] => {
  const [q, r] = id.split(',').map(Number);
  return [q, r];
};
export const hexDistance = (q: number, r: number) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));

export function hexCenter(q: number, r: number): { x: number; y: number } {
  return { x: SQRT3 * (q + r / 2), y: 1.5 * r };
}

/** The 6 corners of a hex, clockwise from the top. */
export function hexCornerIds(q: number, r: number): string[] {
  return [
    `${q},${r},N`,
    `${q + 1},${r - 1},S`,
    `${q},${r + 1},N`,
    `${q},${r},S`,
    `${q - 1},${r + 1},N`,
    `${q},${r - 1},S`,
  ];
}

export function edgeId(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function cornerPos(id: string): { x: number; y: number } {
  const [q, r, s] = id.split(',');
  const c = hexCenter(Number(q), Number(r));
  return { x: c.x, y: c.y + (s === 'N' ? -1 : 1) };
}

export interface CornerInfo {
  id: string;
  hexes: string[];
  edges: string[];
  corners: string[];
  x: number;
  y: number;
}

export interface EdgeInfo {
  id: string;
  corners: [string, string];
  hexes: string[];
  x: number;
  y: number;
}

export interface Geometry {
  hexes: Record<string, Hex>;
  corners: Record<string, CornerInfo>;
  edges: Record<string, EdgeInfo>;
  hexCorners: Record<string, string[]>;
  hexEdges: Record<string, string[]>;
}

export function buildGeometry(hexList: Hex[]): Geometry {
  const geo: Geometry = { hexes: {}, corners: {}, edges: {}, hexCorners: {}, hexEdges: {} };
  for (const h of hexList) geo.hexes[h.id] = h;
  for (const h of hexList) {
    const cs = hexCornerIds(h.q, h.r);
    geo.hexCorners[h.id] = cs;
    geo.hexEdges[h.id] = [];
    for (const c of cs) {
      if (!geo.corners[c]) geo.corners[c] = { id: c, hexes: [], edges: [], corners: [], ...cornerPos(c) };
      geo.corners[c].hexes.push(h.id);
    }
    for (let i = 0; i < 6; i++) {
      const a = cs[i];
      const b = cs[(i + 1) % 6];
      const e = edgeId(a, b);
      if (!geo.edges[e]) {
        const pa = cornerPos(a);
        const pb = cornerPos(b);
        geo.edges[e] = {
          id: e,
          corners: a < b ? [a, b] : [b, a],
          hexes: [],
          x: (pa.x + pb.x) / 2,
          y: (pa.y + pb.y) / 2,
        };
        geo.corners[a].edges.push(e);
        geo.corners[b].edges.push(e);
        geo.corners[a].corners.push(b);
        geo.corners[b].corners.push(a);
      }
      geo.edges[e].hexes.push(h.id);
      geo.hexEdges[h.id].push(e);
    }
  }
  return geo;
}

const cache = new Map<string, Geometry>();
/** Geometry is fixed for the whole game, so it is cached by game id. */
export function geometryFor(state: { id: string; board: { hexes: Hex[]; rev?: number } }): Geometry {
  const key = `${state.id}:${state.board.rev ?? 0}`;
  let g = cache.get(key);
  if (!g) {
    g = buildGeometry(state.board.hexes);
    if (cache.size > 500) cache.clear();
    cache.set(key, g);
  }
  return g;
}

/** Land: anything but sea and unrevealed fog. */
export const isLand = (h: Hex | undefined) => !!h && h.terrain !== 'sea' && h.terrain !== 'fog';
export const isSea = (h: Hex | undefined) => !!h && h.terrain === 'sea';
