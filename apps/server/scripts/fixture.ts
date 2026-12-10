/**
 * TEST-ONLY: writes a game in a hand-made position into data/state.json, so a
 * scenario's special actions can be tried in the browser without playing up to them.
 *
 *   npm -w apps/server run fixture -- <mode> <yourNickname>
 *
 * Stop the server first (it overwrites state.json); start it again afterwards and
 * open http://localhost:5173/room/<printed code>. The two other seats are idle bots
 * whose turns time out after 60 s.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyAction,
  autoAction,
  createGame,
  geometryFor,
  hexCenter,
  isSea,
  legalMoves,
  legalSettlements,
  type GameState,
  type Mode,
  type Rng,
} from '@hex/engine';

const [mode, nick] = process.argv.slice(2) as [Mode, string];
if (!mode || !nick) {
  console.error('usage: fixture <mode> <yourNickname>');
  process.exit(1);
}
const here = dirname(fileURLToPath(import.meta.url));
const file = join(process.env.DATA_DIR ?? join(here, '../../../data'), 'state.json');
const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { users: [], rooms: [] };
const me = [...data.users].reverse().find((u: { name: string }) => u.name.toLowerCase() === nick.toLowerCase());
if (!me) {
  console.error(`No guest called ${nick}. Open the site and pick that nickname first.`);
  process.exit(1);
}

let seed = 7;
const rng: Rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const bots = [1, 2].map((i) => ({ id: randomUUID(), token: randomBytes(16).toString('hex'), name: `IdleBot${i}`, createdAt: Date.now() }));
data.users.push(...bots);
const seats = [
  { id: me.id, name: me.name, color: 'red' as const },
  { id: bots[0].id, name: bots[0].name, color: 'blue' as const },
  { id: bots[1].id, name: bots[1].name, color: 'white' as const },
];
const settings = { mode, tokenMethod: 'random' as const, separatePhases: false, turnTimer: 0 as const };
let s: GameState = createGame({ id: randomUUID(), players: seats, settings, rng });
while (s.phase === 'setup' || s.phase === 'goldChoice') {
  const a = autoAction(s, rng)!;
  s = applyAction(s, a.pid, a.action, rng);
}

// My turn, dice rolled, plenty of everything.
const pid = me.id;
const p = s.players.find((x) => x.id === pid)!;
s.turn.active = pid;
s.turn.rolled = true;
s.turn.number = 4;
s.phase = 'main';
p.hand = { brick: 6, lumber: 6, wool: 6, grain: 6, ore: 6 };
p.devCards = [{ type: 'knight', boughtOnTurn: 1 }];
const geo = geometryFor(s);
const mine = () => Object.keys(s.buildings).filter((c) => s.buildings[c].owner === pid);
const other = (c: string, e: string) => geo.edges[e].corners.find((x) => x !== c)!;

/** Give me a coastal settlement (closest to `target`) if I have none. */
function ensureCoast(target: string) {
  const coastal = (c: string) => geo.corners[c].hexes.some((h) => isSea(geo.hexes[h]));
  if (mine().some(coastal)) return;
  const asSetup = { ...s, phase: 'setup', setup: { ...s.setup!, lastCorner: null } } as GameState;
  const t = geo.corners[target];
  const spot = legalSettlements(asSetup, pid)
    .filter(coastal)
    .sort((a, b) => Math.hypot(geo.corners[a].x - t.x, geo.corners[a].y - t.y) - Math.hypot(geo.corners[b].x - t.x, geo.corners[b].y - t.y))[0];
  s.buildings[spot] = { owner: pid, type: 'settlement' };
  p.piecesLeft.settlements--;
}

/** Lay own ships from one of my buildings along a sea path toward `target` corner. */
function sailTo(target: string, stopShort = 1) {
  ensureCoast(target);
  const starts = mine().filter((c) => geo.corners[c].edges.some((e) => geo.edges[e].hexes.some((h) => isSea(geo.hexes[h]))));
  const prev = new Map<string, [string, string] | null>(starts.map((c) => [c, null]));
  const queue = [...starts];
  while (queue.length) {
    const c = queue.shift()!;
    if (c === target) break;
    for (const e of geo.corners[c].edges) {
      if (!geo.edges[e].hexes.some((h) => isSea(geo.hexes[h])) || s.roads[e] || s.ships[e] || s.scenario.seaItems[e]) continue;
      const n = other(c, e);
      if (prev.has(n) || (s.buildings[n] && n !== target)) continue;
      prev.set(n, [c, e]);
      queue.push(n);
    }
  }
  const path: string[] = [];
  for (let c = target; prev.get(c); c = prev.get(c)![0]) path.unshift(prev.get(c)![1]);
  for (const e of path.slice(0, Math.max(0, path.length - stopShort))) {
    s.ships[e] = { owner: pid, builtOnTurn: 1 };
    p.piecesLeft.ships--;
  }
  return path;
}

switch (mode) {
  case 'tribe': {
    // A harbor floating one ship away, and a coastal settlement to put it by.
    const near = (e: string) => Math.min(...mine().map((c) => Math.hypot(geo.edges[e].x - geo.corners[c].x, geo.edges[e].y - geo.corners[c].y)));
    const item = Object.keys(s.scenario.seaItems).sort((a, b) => near(a) - near(b))[0];
    s.scenario.seaItems[item] = { kind: 'harbor', harbor: 'ore' };
    sailTo(geo.edges[item].corners[0], 0);
    break;
  }
  case 'weavers': {
    // One ship short of a village; an opponent with cloth and a ship next to open sea.
    const nearV = (h: string) => Math.min(...mine().map((c) => Math.hypot(hexCenter(geo.hexes[h].q, geo.hexes[h].r).x - geo.corners[c].x, hexCenter(geo.hexes[h].q, geo.hexes[h].r).y - geo.corners[c].y)));
    const [vhex] = Object.keys(s.scenario.villages).sort((a, b) => nearV(a) - nearV(b));
    sailTo(geo.hexCorners[vhex][0], 1);
    const opp = s.players.find((x) => x.id !== pid)!;
    opp.cloth = 3;
    // An opponent ship on open sea next to my route, so the pirate can rob them.
    const myShips = Object.keys(s.ships).filter((e) => s.ships[e].owner === pid);
    const spot = Object.keys(geo.edges).find(
      (e) => !s.ships[e] && geo.edges[e].hexes.every((h) => isSea(geo.hexes[h])) && myShips.some((m) => geo.edges[m].hexes.some((h) => geo.edges[e].hexes.includes(h))),
    );
    if (spot) s.ships[spot] = { owner: opp.id, builtOnTurn: 1 };
    break;
  }
  case 'fog': {
    const fogCorner = Object.keys(geo.corners).find((c) => geo.corners[c].hexes.some((h) => geo.hexes[h].terrain === 'fog'))!;
    sailTo(fogCorner, 1);
    break;
  }
  case 'corsairs': {
    // A ship line up to the landing spot, two warships, one Knight to arm another.
    const f = s.scenario.corsair!.fortresses.find((x) => x.owner === pid)!;
    let guard = 0;
    while (!Object.keys(s.ships).some((e) => s.ships[e].owner === pid && geo.edges[e].corners.includes(f.beachhead)) && guard++ < 20) {
      const legal = legalMoves(s, pid).ships;
      if (!legal.length) break;
      const d = (e: string) => Math.hypot(geo.edges[e].x - geo.corners[f.beachhead].x, geo.edges[e].y - geo.corners[f.beachhead].y);
      const e = legal.sort((a, b) => d(a) - d(b))[0];
      s.ships[e] = { owner: pid, builtOnTurn: 1 };
      p.piecesLeft.ships--;
    }
    Object.keys(s.ships).filter((e) => s.ships[e].owner === pid).slice(0, 2).forEach((e) => (s.ships[e].warship = true));
    break;
  }
  case 'wonders': {
    // Two cities: the Theater can be claimed.
    for (const c of mine()) {
      s.buildings[c].type = 'city';
      p.piecesLeft.cities--;
      p.piecesLeft.settlements++;
    }
    p.hand = { brick: 10, lumber: 10, wool: 10, grain: 10, ore: 10 };
    break;
  }
}

const code = 'FX' + randomBytes(3).toString('hex').slice(0, 4).toUpperCase();
data.rooms = data.rooms.filter((r: { code: string }) => !r.code.startsWith('FX'));
data.rooms.push({
  code, hostId: pid, settings, isPublic: false, status: 'playing', chat: [], game: s, kicked: [],
  createdAt: Date.now(), waitKey: '', waitSince: Date.now(), history: [],
  seats: seats.map((x) => ({ ...x, ready: true, connected: false, disconnectedAt: Date.now() })),
});
writeFileSync(file, JSON.stringify(data));
console.log(`${mode}: open http://localhost:5173/room/${code}`);
