import { geometryFor, isLand, isSea, type Geometry } from './geometry';
import { shuffle } from './maps';
import { MODES, WONDERS, WONDER_LEVELS, generateScenario } from './scenarios';
import {
  COSTS,
  EngineError,
  PRODUCES,
  RESOURCES,
  emptyHand,
  fullHand,
  handTotal,
  type Action,
  type Color,
  type DevCard,
  type GameSettings,
  type GameState,
  type Hand,
  type LogFx,
  type PlayerState,
  type Resource,
  type Rng,
  type Terrain,
  type WonderId,
} from './types';

// ---------------------------------------------------------------- helpers

const fail = (code: ConstructorParameters<typeof EngineError>[0], msg: string): never => {
  throw new EngineError(code, msg);
};

export const player = (s: GameState, id: string): PlayerState =>
  s.players.find((p) => p.id === id) ?? fail('INVALID', 'Unknown player');

const name = (s: GameState, id: string) => player(s, id).name;

/** The number of the next log line. Not the log's length: old lines may have been dropped. */
export const nextLogN = (s: GameState) => (s.log.at(-1)?.n ?? -1) + 1;

function log(s: GameState, text: string, priv?: Record<string, string> | null, fx?: LogFx) {
  s.log.push({ n: nextLogN(s), text, ...(priv ? { private: priv } : {}), ...(fx ? { fx } : {}) });
}

/** Only the resources actually in a hand, for compact event data. */
const nonZero = (h: Partial<Hand>): Partial<Hand> => Object.fromEntries(Object.entries(h).filter(([, n]) => n)) as Partial<Hand>;

const canAfford = (h: Hand, cost: Partial<Hand>) => RESOURCES.every((r) => h[r] >= (cost[r] ?? 0));

function pay(s: GameState, p: PlayerState, cost: Partial<Hand>) {
  if (!canAfford(p.hand, cost)) fail('INSUFFICIENT_RESOURCES', 'Not enough resources');
  for (const r of RESOURCES) {
    const n = cost[r] ?? 0;
    p.hand[r] -= n;
    s.bank[r] += n;
  }
}

function giveFromBank(s: GameState, p: PlayerState, r: Resource, n: number) {
  const k = Math.min(n, s.bank[r]);
  s.bank[r] -= k;
  p.hand[r] += k;
  p.resourcesGained += k;
  return k;
}

const fmtHand = (h: Partial<Hand>) =>
  RESOURCES.filter((r) => (h[r] ?? 0) > 0)
    .map((r) => `${h[r]} ${r}`)
    .join(', ') || 'nothing';

export function randInt(rng: Rng, n: number) {
  return Math.floor(rng() * n);
}

// ---------------------------------------------------------------- creation

export interface NewPlayer {
  id: string;
  name: string;
  color: Color;
}

export const modeName = (m: GameState['mode']) => MODES.find((x) => x.id === m)?.name ?? m;

export function createGame(opts: { id: string; players: NewPlayer[]; settings: GameSettings; rng: Rng; now?: number }): GameState {
  const { id, players, settings, rng } = opts;
  if (players.length < 3 || players.length > 4) fail('INVALID', 'Catan is played by 3–4 players');
  const map = generateScenario(settings.mode, players.length, settings.tokenMethod, rng);
  const sc = map.scenario;
  let cards: DevCard[] = [
    ...Array<DevCard>(14).fill('knight'),
    ...Array<DevCard>(5).fill('vp'),
    'roadBuilding', 'roadBuilding', 'yearOfPlenty', 'yearOfPlenty', 'monopoly', 'monopoly',
  ];
  if (sc.corsair) {
    // 3 players: no VP cards. 4 players: VP cards act as Knights.
    cards = players.length === 3 ? cards.filter((c) => c !== 'vp') : cards.map((c) => (c === 'vp' ? 'knight' : c));
  }
  const deck = shuffle(cards, rng);
  // Lost Coast: the top development cards go face down onto sea edges.
  for (const item of Object.values(sc.seaItems)) if (item.kind === 'dev') item.card = deck.pop();
  if (sc.corsair) sc.corsair.fortresses.forEach((f) => (f.owner = players[Number(f.owner)].id));

  const s: GameState = {
    id,
    version: 0,
    mode: settings.mode,
    settings,
    vpTarget: map.vpTarget,
    phase: 'setup',
    board: { hexes: map.hexes, harbors: map.harbors, robberHex: map.robberHex, pirateHex: map.pirateHex, rev: 0 },
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      hand: emptyHand(),
      devCards: [],
      knightsPlayed: 0,
      piecesLeft: { roads: 15, settlements: 5, cities: 4, ships: settings.mode === 'base' ? 0 : 15 },
      islandBonuses: [],
      homeRegions: [],
      vpTokens: 0,
      cloth: 0,
      heldHarbors: [],
      resourcesGained: 0,
    })),
    buildings: {},
    roads: {},
    ships: {},
    bank: { brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19 },
    devDeck: deck,
    setup: null,
    turn: {
      number: 0, active: players[0].id, rolled: false, devPlayed: false, dice: null,
      shipMoved: false, freeRoads: 0, built: false, startedAt: opts.now ?? Date.now(),
    },
    robber: null,
    pendingDiscards: {},
    pendingGold: {},
    pendingProduction: null,
    goldReturn: 'main',
    tradeOffers: [],
    nextOfferId: 1,
    longest: { holder: null, lengths: Object.fromEntries(players.map((p) => [p.id, 0])) },
    largestArmy: { holder: null },
    lastProduction: null,
    stats: { dice: Array(13).fill(0) },
    log: [],
    scenario: sc,
    winner: null,
  };
  for (const pre of map.preplaced?.buildings ?? []) {
    const pl = s.players[pre.seat];
    s.buildings[pre.corner] = { owner: pl.id, type: 'settlement' };
    pl.piecesLeft.settlements--;
  }
  for (const pre of map.preplaced?.ships ?? []) {
    const pl = s.players[pre.seat];
    s.ships[pre.edge] = { owner: pl.id, builtOnTurn: 0 };
    pl.piecesLeft.ships--;
  }
  log(s, `New ${modeName(settings.mode)} game. First to ${s.vpTarget} VP wins.`);

  // Every player rolls both dice; the highest roll starts (ties re-roll).
  let contenders = s.players.map((p) => p.id);
  while (contenders.length > 1) {
    const rolls = contenders.map((pid) => {
      const v = 2 + randInt(rng, 6) + randInt(rng, 6);
      log(s, `${name(s, pid)} rolls ${v} for the start.`);
      return [pid, v] as const;
    });
    const best = Math.max(...rolls.map((x) => x[1]));
    contenders = rolls.filter((x) => x[1] === best).map((x) => x[0]);
  }
  const start = s.players.findIndex((p) => p.id === contenders[0]);
  const seat = s.players.map((_, i) => s.players[(start + i) % s.players.length].id);
  const order: string[] = [];
  for (let r = 0; r < sc.setupRounds; r++) order.push(...(r % 2 === 0 ? seat : seat.slice().reverse()));
  s.setup = { order, index: 0, step: 'settlement', lastCorner: null };
  s.turn.active = seat[0];
  log(s, `${name(s, seat[0])} starts. Place a settlement and a ${s.mode === 'base' ? 'road' : 'road or ship'}.`);
  return s;
}

// ---------------------------------------------------------------- board queries

/** Owner of the building at a corner; an uncaptured fortress blocks everyone. */
const ownerAt = (s: GameState, c: string) => {
  const b = s.buildings[c];
  if (b) return b.owner;
  if (s.scenario.corsair?.fortresses.some((f) => f.corner === c && !f.captured)) return '#fortress';
  return null;
};

const landHexes = (geo: Geometry, c: string) => geo.corners[c].hexes.map((h) => geo.hexes[h]).filter((h) => isLand(h));

function cornerBuildable(s: GameState, geo: Geometry, c: string) {
  const info = geo.corners[c];
  if (!info) return false;
  const land = landHexes(geo, c);
  if (!land.length) return false;
  if (ownerAt(s, c)) return false;
  if (!info.corners.every((n) => !ownerAt(s, n))) return false;
  const sc = s.scenario;
  if (land.some((h) => h.island !== null && sc.noSettleRegions.includes(h.island))) return false;
  if (sc.numberedOnly && !land.some((h) => h.number !== null)) return false;
  return true;
}

const edgeTakesRoad = (geo: Geometry, e: string) => geo.edges[e].hexes.some((h) => isLand(geo.hexes[h]));
const edgeTakesShip = (s: GameState, geo: Geometry, e: string) =>
  s.mode !== 'base' && geo.edges[e].hexes.some((h) => isSea(geo.hexes[h]));
const edgeFree = (s: GameState, e: string) => !s.roads[e] && !s.ships[e];
const pirateBlocks = (s: GameState, geo: Geometry, e: string) =>
  s.scenario.hasPirate && !!s.board.pirateHex && geo.edges[e].hexes.includes(s.board.pirateHex);

function setupCornerAllowed(s: GameState, geo: Geometry, c: string) {
  const sc = s.scenario;
  if (sc.setupRegions && !landHexes(geo, c).some((h) => h.island !== null && sc.setupRegions!.includes(h.island))) return false;
  const m = sc.markers;
  if (m.wall.includes(c) || m.bridge.includes(c) || m.noSetup.includes(c)) return false;
  return true;
}

function roadConnects(s: GameState, geo: Geometry, pid: string, e: string, ignoreShip?: string) {
  return geo.edges[e].corners.some((c) => {
    const o = ownerAt(s, c);
    if (o === pid) return true;
    if (o) return false;
    return geo.corners[c].edges.some((x) => x !== e && s.roads[x] === pid && x !== ignoreShip);
  });
}

function shipConnects(s: GameState, geo: Geometry, pid: string, e: string, ignoreShip?: string) {
  return geo.edges[e].corners.some((c) => {
    const o = ownerAt(s, c);
    if (o === pid) return true;
    if (o) return false;
    return geo.corners[c].edges.some((x) => x !== e && x !== ignoreShip && s.ships[x]?.owner === pid);
  });
}

function settlementConnected(s: GameState, geo: Geometry, pid: string, c: string) {
  return geo.corners[c].edges.some((e) => s.roads[e] === pid || s.ships[e]?.owner === pid);
}

export function legalSettlements(s: GameState, pid: string): string[] {
  const geo = geometryFor(s);
  const setup = s.phase === 'setup';
  return Object.keys(geo.corners).filter(
    (c) =>
      cornerBuildable(s, geo, c) &&
      (setup ? setupCornerAllowed(s, geo, c) : settlementConnected(s, geo, pid, c)),
  );
}

export function legalRoads(s: GameState, pid: string): string[] {
  const geo = geometryFor(s);
  const setupCorner = s.phase === 'setup' ? s.setup?.lastCorner : null;
  return Object.keys(geo.edges).filter((e) => {
    if (!edgeTakesRoad(geo, e) || !edgeFree(s, e)) return false;
    if (setupCorner) return geo.edges[e].corners.includes(setupCorner);
    return roadConnects(s, geo, pid, e);
  });
}

export function legalShips(s: GameState, pid: string, ignoreShip?: string): string[] {
  if (s.mode === 'base') return [];
  const geo = geometryFor(s);
  const setupCorner = s.phase === 'setup' ? s.setup?.lastCorner : null;
  const line = s.scenario.corsair && !setupCorner ? corsairLine(s, geo, pid, ignoreShip) : null;
  return Object.keys(geo.edges).filter((e) => {
    if (e === ignoreShip) return false;
    if (!edgeTakesShip(s, geo, e) || !edgeFree(s, e) || pirateBlocks(s, geo, e)) return false;
    if (setupCorner) return geo.edges[e].corners.includes(setupCorner);
    if (!shipConnects(s, geo, pid, e, ignoreShip)) return false;
    return line ? line(e) : true;
  });
}

// ---------------------------------------------------------------- corsair waters

function corsairFortress(s: GameState, pid: string) {
  return s.scenario.corsair?.fortresses.find((f) => f.owner === pid) ?? null;
}

const inWaters = (s: GameState, geo: Geometry, e: string) =>
  geo.edges[e].hexes.some((h) => s.scenario.corsair!.waters.includes(h));

/** Distance in ship steps from every corner to a target corner. */
function shipDistances(s: GameState, geo: Geometry, target: string): Map<string, number> {
  const dist = new Map<string, number>([[target, 0]]);
  const queue = [target];
  while (queue.length) {
    const c = queue.shift()!;
    for (const e of geo.corners[c].edges) {
      if (!edgeTakesShip(s, geo, e)) continue;
      const [a, b] = geo.edges[e].corners;
      const n = a === c ? b : a;
      if (!dist.has(n)) {
        dist.set(n, dist.get(c)! + 1);
        queue.push(n);
      }
    }
  }
  return dist;
}

/**
 * Corsair waters: each player's ships there form one unbranched line, each new
 * ship one step closer to their landing spot (then to their stronghold).
 */
function corsairLine(s: GameState, geo: Geometry, pid: string, ignoreShip?: string): (e: string) => boolean {
  const f = corsairFortress(s, pid);
  const mine = Object.keys(s.ships).filter((e) => e !== ignoreShip && s.ships[e].owner === pid);
  const reached = s.buildings[f?.beachhead ?? '']?.owner === pid || mine.some((e) => geo.edges[e].corners.includes(f?.beachhead ?? ''));
  const target = f ? (reached ? f.corner : f.beachhead) : null;
  const dist = target ? shipDistances(s, geo, target) : new Map<string, number>();
  const d = (c: string) => dist.get(c) ?? Infinity;
  // The line's end: the corner of a water ship farthest (along own ships) from own buildings.
  const steps = new Map<string, number>();
  const starts = Object.keys(s.buildings).filter((c) => s.buildings[c].owner === pid);
  starts.forEach((c) => steps.set(c, 0));
  const queue = [...starts];
  while (queue.length) {
    const c = queue.shift()!;
    for (const e of geo.corners[c].edges) {
      if (!mine.includes(e)) continue;
      const [a, b] = geo.edges[e].corners;
      const n = a === c ? b : a;
      if (!steps.has(n)) {
        steps.set(n, steps.get(c)! + 1);
        queue.push(n);
      }
    }
  }
  const lineCorners = mine.filter((e) => inWaters(s, geo, e)).flatMap((e) => geo.edges[e].corners);
  const lineEnd = lineCorners.length ? lineCorners.sort((a, b) => (steps.get(b) ?? -1) - (steps.get(a) ?? -1))[0] : null;
  return (e) => {
    if (!inWaters(s, geo, e)) return true;
    if (!target) return false;
    const [a, b] = geo.edges[e].corners;
    const ownAt = (c: string) => ownerAt(s, c) === pid || mine.some((x) => geo.edges[x].corners.includes(c));
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!ownAt(from) || d(to) !== d(from) - 1) continue;
      if (lineEnd && from !== lineEnd) continue; // extend the one line at its end: no branches
      return true;
    }
    return false;
  };
}

export function legalCities(s: GameState, pid: string): string[] {
  return Object.entries(s.buildings)
    .filter(([, b]) => b.owner === pid && b.type === 'settlement')
    .map(([c]) => c);
}

/** A ship can move if it was not built this turn, has an open end, and is not next to the pirate. */
export function movableShips(s: GameState, pid: string): string[] {
  if (s.mode === 'base') return [];
  const geo = geometryFor(s);
  return Object.entries(s.ships)
    .filter(([e, sh]) => {
      if (sh.owner !== pid || sh.builtOnTurn === s.turn.number) return false;
      if (pirateBlocks(s, geo, e)) return false;
      if (villageLocked(s, geo, pid, e)) return false;
      return geo.edges[e].corners.some((c) => {
        if (ownerAt(s, c) === pid) return false;
        return !geo.corners[c].edges.some((x) => x !== e && s.ships[x]?.owner === pid);
      });
    })
    .map(([e]) => e);
}

export function shipMoveTargets(s: GameState, pid: string, from: string): string[] {
  if (!movableShips(s, pid).includes(from)) return [];
  return legalShips(s, pid, from);
}

export function robberTargets(s: GameState): { robber: string[]; pirate: string[] } {
  const sc = s.scenario;
  const pirateOk = sc.hasPirate && (!Object.keys(sc.villages).length || hasRelation(s, s.turn.active));
  return {
    robber: sc.hasRobber
      ? s.board.hexes
          .filter((h) => isLand(h) && h.id !== s.board.robberHex && !sc.robberBanned.includes(h.id) && (!sc.numberedOnly || h.number !== null))
          .map((h) => h.id)
      : [],
    pirate: pirateOk ? s.board.hexes.filter((h) => isSea(h) && h.id !== s.board.pirateHex).map((h) => h.id) : [],
  };
}

const hasRelation = (s: GameState, pid: string) => Object.values(s.scenario.villages).some((v) => v.relations.includes(pid));

/** Pieces of a player's network reachable from their buildings (optionally without one edge). */
function networkCorners(s: GameState, geo: Geometry, pid: string, without?: string): Set<string> {
  const seen = new Set<string>(Object.keys(s.buildings).filter((c) => s.buildings[c].owner === pid));
  const queue = [...seen];
  while (queue.length) {
    const c = queue.shift()!;
    const o = ownerAt(s, c);
    if (o && o !== pid) continue;
    for (const e of geo.corners[c].edges) {
      if (e === without || (s.roads[e] !== pid && s.ships[e]?.owner !== pid)) continue;
      const [a, b] = geo.edges[e].corners;
      const n = a === c ? b : a;
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}

/** Weavers: a ship on your route to a village you trade with cannot move. */
function villageLocked(s: GameState, geo: Geometry, pid: string, ship: string) {
  const vs = Object.entries(s.scenario.villages).filter(([, v]) => v.relations.includes(pid));
  if (!vs.length) return false;
  const reach = networkCorners(s, geo, pid, ship);
  return vs.some(([hex]) => !geo.hexCorners[hex].some((c) => reach.has(c)));
}

export function harborSpots(s: GameState, pid: string): string[] {
  if (!player(s, pid).heldHarbors.length) return [];
  const geo = geometryFor(s);
  const used = new Set(s.board.harbors.flatMap((h) => geo.edges[h.edge].corners));
  return Object.values(geo.edges)
    .filter((e) => {
      const hs = e.hexes.map((h) => geo.hexes[h]);
      if (!(hs.some(isLand) && hs.some(isSea))) return false;
      if (!e.corners.some((c) => s.buildings[c]?.owner === pid)) return false;
      return !e.corners.some((c) => used.has(c));
    })
    .map((e) => e.id);
}

export function harborRates(s: GameState, pid: string): Record<Resource, number> {
  const geo = geometryFor(s);
  const rates = { brick: 4, lumber: 4, wool: 4, grain: 4, ore: 4 } as Record<Resource, number>;
  for (const hb of s.board.harbors) {
    if (!geo.edges[hb.edge].corners.some((c) => ownerAt(s, c) === pid)) continue;
    if (hb.type === 'any') for (const r of RESOURCES) rates[r] = Math.min(rates[r], 3);
    else rates[hb.type] = 2;
  }
  return rates;
}

// ---------------------------------------------------------------- longest road / route

export function longestRoute(s: GameState, pid: string): number {
  const geo = geometryFor(s);
  type Piece = { e: string; kind: 'r' | 's' };
  const mine: Piece[] = [];
  for (const [e, o] of Object.entries(s.roads)) if (o === pid) mine.push({ e, kind: 'r' });
  for (const [e, sh] of Object.entries(s.ships)) if (sh.owner === pid) mine.push({ e, kind: 's' });
  if (!mine.length) return 0;
  const at: Record<string, Piece[]> = {};
  for (const p of mine) for (const c of geo.edges[p.e].corners) (at[c] ??= []).push(p);
  const used = new Set<string>();
  const walk = (c: string, prev: 'r' | 's'): number => {
    const o = ownerAt(s, c);
    if (o && o !== pid) return 0; // an opponent's building stops the route
    let best = 0;
    for (const p of at[c] ?? []) {
      if (used.has(p.e)) continue;
      if (p.kind !== prev && o !== pid) continue; // road↔ship only at own building
      used.add(p.e);
      const [a, b] = geo.edges[p.e].corners;
      best = Math.max(best, 1 + walk(a === c ? b : a, p.kind));
      used.delete(p.e);
    }
    return best;
  };
  let best = 0;
  for (const p of mine) {
    const [a, b] = geo.edges[p.e].corners;
    used.add(p.e);
    best = Math.max(best, 1 + walk(b, p.kind), 1 + walk(a, p.kind));
    used.delete(p.e);
  }
  return best;
}

function updateLongest(s: GameState) {
  for (const p of s.players) s.longest.lengths[p.id] = longestRoute(s, p.id);
  if (s.scenario.noLongest) return;
  const L = s.longest.lengths;
  const max = Math.max(...Object.values(L));
  const holder = s.longest.holder;
  const label = s.mode === 'base' ? 'Longest Road' : 'Longest Route';
  if (holder && L[holder] >= 5 && L[holder] === max) return; // still (tied for) longest
  const leaders = Object.keys(L).filter((id) => L[id] === max);
  const next = max >= 5 && leaders.length === 1 ? leaders[0] : null;
  if (next !== holder) {
    s.longest.holder = next;
    if (next) log(s, `${name(s, next)} takes ${label} (${max}).`, null, { k: 'award', pid: next });
    else log(s, `${label} is set aside.`, null, { k: 'award', pid: null });
  }
}

function updateArmy(s: GameState, pid: string) {
  const p = player(s, pid);
  const h = s.largestArmy.holder;
  if (s.scenario.noArmy || p.knightsPlayed < 3 || h === pid) return;
  if (!h || p.knightsPlayed > player(s, h).knightsPlayed) {
    s.largestArmy.holder = pid;
    log(s, `${p.name} takes Largest Army (${p.knightsPlayed} knights).`, null, { k: 'award', pid: p.id });
  }
}

// ---------------------------------------------------------------- victory points

export function vpBreakdown(s: GameState, pid: string) {
  const b = Object.values(s.buildings).filter((x) => x.owner === pid);
  const p = player(s, pid);
  return {
    settlements: b.filter((x) => x.type === 'settlement').length,
    cities: b.filter((x) => x.type === 'city').length * 2,
    longest: s.longest.holder === pid ? 2 : 0,
    army: s.largestArmy.holder === pid ? 2 : 0,
    islands: p.islandBonuses.length * s.scenario.regionBonus,
    tokens: p.vpTokens,
    cloth: Math.floor(p.cloth / 2),
    vpCards: p.devCards.filter((d) => d.type === 'vp').length,
  };
}

export function victoryPoints(s: GameState, pid: string, includeHidden = true) {
  const v = vpBreakdown(s, pid);
  return v.settlements + v.cities + v.longest + v.army + v.islands + v.tokens + v.cloth + (includeHidden ? v.vpCards : 0);
}

const wonderLevel = (s: GameState, pid: string) =>
  Object.values(s.scenario.wonders).find((w) => w?.owner === pid)?.level ?? -1;

function endGame(s: GameState, pid: string, why: string) {
  s.winner = pid;
  s.phase = 'ended';
  s.tradeOffers = [];
  log(s, `🏆 ${name(s, pid)} wins${why}!`, null, { k: 'win', pid });
}

/** The scenario's own winning condition, checked at any point in the active player's turn. */
function checkWin(s: GameState) {
  if (s.phase === 'ended' || s.phase === 'setup') return;
  const pid = s.turn.active;
  const vp = victoryPoints(s, pid);
  const sc = s.scenario;
  if (sc.corsair) {
    const f = corsairFortress(s, pid);
    if (f?.captured && vp >= s.vpTarget) endGame(s, pid, ` — stronghold taken, ${vp} VP`);
    return;
  }
  if (Object.keys(sc.wonders).length) {
    const mine = wonderLevel(s, pid);
    if (mine >= WONDER_LEVELS) return endGame(s, pid, ' by completing a wonder');
    const others = s.players.filter((p) => p.id !== pid).map((p) => wonderLevel(s, p.id));
    if (vp >= s.vpTarget && mine >= 1 && others.every((l) => l < mine)) endGame(s, pid, ` with ${vp} VP and the highest wonder`);
    return;
  }
  if (vp >= s.vpTarget) endGame(s, pid, ` with ${vp} VP`);
}

// ---------------------------------------------------------------- production

/** Give owed resources, applying the bank-shortage rule per resource. */
function distribute(s: GameState, owed: Record<string, Hand>) {
  const gains: Record<string, Hand> = {};
  for (const r of RESOURCES) {
    const owedTo = Object.keys(owed).filter((pid) => owed[pid][r] > 0);
    const total = owedTo.reduce((t, pid) => t + owed[pid][r], 0);
    if (!total) continue;
    if (total > s.bank[r]) {
      if (owedTo.length === 1) {
        const pid = owedTo[0];
        const k = giveFromBank(s, player(s, pid), r, owed[pid][r]);
        (gains[pid] ??= emptyHand())[r] += k;
        log(s, `The bank is short of ${r}: ${name(s, pid)} gets only ${k}.`);
      } else {
        log(s, `The bank is short of ${r}: no one gets ${r}.`);
      }
      continue;
    }
    for (const pid of owedTo) {
      giveFromBank(s, player(s, pid), r, owed[pid][r]);
      (gains[pid] ??= emptyHand())[r] += owed[pid][r];
    }
  }
  for (const [pid, h] of Object.entries(gains)) log(s, `${name(s, pid)} receives ${fmtHand(h)}.`, null, { k: 'gain', pid, hand: nonZero(h) });
  s.lastProduction = { n: nextLogN(s), gains };
}

function produce(s: GameState, roll: number) {
  const geo = geometryFor(s);
  const owed: Record<string, Hand> = {};
  const gold: Record<string, number> = {};
  for (const h of s.board.hexes) {
    if (h.number !== roll || h.id === s.board.robberHex) continue;
    const village = s.scenario.villages[h.id];
    if (village) {
      if (!village.cloth) continue;
      for (const pid of village.relations) {
        if (village.cloth > 0) village.cloth--;
        else if (s.scenario.clothSupply > 0) s.scenario.clothSupply--;
        else continue;
        player(s, pid).cloth++;
        log(s, `${name(s, pid)} takes 1 cloth from a village.`);
      }
      continue;
    }
    const res = PRODUCES[h.terrain];
    for (const c of geo.hexCorners[h.id]) {
      const b = s.buildings[c];
      if (!b) continue;
      const n = b.type === 'city' ? 2 : 1;
      if (h.terrain === 'gold') gold[b.owner] = (gold[b.owner] ?? 0) + n;
      else if (res) (owed[b.owner] ??= emptyHand())[res] += n;
    }
  }
  for (const [pid, n] of Object.entries(gold)) {
    s.pendingGold[pid] = (s.pendingGold[pid] ?? 0) + n;
    log(s, `${name(s, pid)} picks ${n} resource(s) from a gold field.`);
  }
  if (Object.keys(s.pendingGold).length) {
    s.pendingProduction = owed;
    s.goldReturn = 'main';
    s.phase = 'goldChoice';
    return;
  }
  distribute(s, owed);
  if (!Object.keys(owed).length) log(s, 'No one produces anything.');
  s.phase = 'main';
}

// ---------------------------------------------------------------- robber / pirate

function stealCandidates(s: GameState, hex: string, kind: 'robber' | 'pirate'): string[] {
  const geo = geometryFor(s);
  const set = new Set<string>();
  if (kind === 'robber') {
    for (const c of geo.hexCorners[hex]) {
      const o = ownerAt(s, c);
      if (o) set.add(o);
    }
  } else {
    for (const e of geo.hexEdges[hex]) if (s.ships[e]) set.add(s.ships[e].owner);
  }
  set.delete(s.turn.active);
  return [...set].filter((pid) => handTotal(player(s, pid).hand) > 0 || (kind === 'pirate' && player(s, pid).cloth > 0));
}

function doSteal(s: GameState, victim: string, rng: Rng, take: 'resource' | 'cloth' = 'resource') {
  const v = player(s, victim);
  const thief = player(s, s.turn.active);
  if (take === 'cloth' || handTotal(v.hand) === 0) {
    if (v.cloth > 0) {
      v.cloth--;
      thief.cloth++;
      log(s, `${thief.name} steals 1 cloth from ${v.name}.`, null, { k: 'steal', from: v.id, to: thief.id, res: 'cloth' });
    }
    return;
  }
  const pool: Resource[] = RESOURCES.flatMap((r) => Array<Resource>(v.hand[r]).fill(r));
  if (pool.length) {
    const r = pool[randInt(rng, pool.length)];
    v.hand[r]--;
    thief.hand[r]++;
    log(s, `${thief.name} steals a card from ${v.name}.`, {
      [thief.id]: `You steal 1 ${r} from ${v.name}.`,
      [v.id]: `${thief.name} steals 1 ${r} from you.`,
    }, { k: 'steal', from: v.id, to: thief.id, res: r });
  }
}

function finishRobber(s: GameState) {
  const back = s.robber?.returnTo ?? 'main';
  s.robber = null;
  s.phase = back;
}

function startRobber(s: GameState, returnTo: 'roll' | 'main') {
  s.robber = { returnTo, candidates: [], target: 'robber' };
  s.phase = 'moveRobber';
  if (!s.scenario.hasRobber && !robberTargets(s).pirate.length) {
    // Corsair Strongholds (no robber): steal 1 card from any player instead.
    const cands = s.players.filter((p) => p.id !== s.turn.active && handTotal(p.hand) > 0).map((p) => p.id);
    s.robber.candidates = cands;
    if (cands.length) s.phase = 'steal';
    else finishRobber(s);
  } else if (!robberTargets(s).robber.length && !robberTargets(s).pirate.length) {
    finishRobber(s);
  }
}

// ---------------------------------------------------------------- setup

function advanceSetup(s: GameState) {
  const st = s.setup!;
  st.index++;
  st.step = 'settlement';
  st.lastCorner = null;
  if (st.index >= st.order.length) {
    s.setup = null;
    s.phase = 'roll';
    s.turn = { ...s.turn, number: 1, active: st.order[0], rolled: false, devPlayed: false, dice: null, shipMoved: false, freeRoads: 0, built: false };
    log(s, `Set-up complete. ${name(s, st.order[0])}'s turn.`);
    return;
  }
  s.turn.active = st.order[st.index];
}

// ---------------------------------------------------------------- island bonus

function homeOf(s: GameState, pid: string): number[] {
  return s.scenario.homeMode === 'perPlayer' ? player(s, pid).homeRegions : (s.scenario.setupRegions ?? []);
}

function islandBonus(s: GameState, pid: string, corner: string) {
  const sc = s.scenario;
  if (!sc.regionBonus) return;
  const geo = geometryFor(s);
  const p = player(s, pid);
  const home = homeOf(s, pid);
  for (const h of landHexes(geo, corner)) {
    const isl = h.island;
    if (isl === null || isl < 0 || home.includes(isl) || p.islandBonuses.includes(isl)) continue;
    p.islandBonuses.push(isl);
    log(s, `${p.name} settles a new island: +${sc.regionBonus} VP.`);
  }
}

// ---------------------------------------------------------------- scenario effects of new pieces

/** Fog Banks: reveal fog spaces touching the corners of a new road or ship. */
function revealFog(s: GameState, pid: string, edge: string) {
  const fog = s.scenario.fog;
  if (!fog) return;
  const geo = geometryFor(s);
  const p = player(s, pid);
  const hexIds = [...new Set(geo.edges[edge].corners.flatMap((c) => geo.corners[c].hexes))];
  let changed = false;
  for (const id of hexIds) {
    const hex = s.board.hexes.find((h) => h.id === id)!;
    if (hex.terrain !== 'fog' || !fog.stack.length) continue;
    const t = fog.stack.pop() as Terrain;
    hex.terrain = t;
    changed = true;
    if (t === 'sea') {
      log(s, `${p.name} reveals open sea.`);
      continue;
    }
    hex.island = 9;
    if (t !== 'desert') hex.number = fog.discs.pop() ?? null;
    const res = PRODUCES[t];
    if (res) {
      const k = giveFromBank(s, p, res, 1);
      log(s, `${p.name} discovers ${t}${hex.number ? ` (${hex.number})` : ''} and takes ${k} ${res}.`);
    } else if (t === 'gold') {
      s.pendingGold[pid] = (s.pendingGold[pid] ?? 0) + 1;
      log(s, `${p.name} discovers a gold field and picks 1 resource.`);
    } else log(s, `${p.name} discovers ${t}.`);
  }
  if (changed) s.board.rev++;
}

/** Lost Coast: a ship arriving on an item edge picks it up. */
function pickUp(s: GameState, pid: string, edge: string) {
  const item = s.scenario.seaItems[edge];
  if (!item) return;
  const p = player(s, pid);
  delete s.scenario.seaItems[edge];
  if (item.kind === 'vp') {
    p.vpTokens++;
    log(s, `${p.name} finds a VP token (+1 VP).`);
  } else if (item.kind === 'dev') {
    p.devCards.push({ type: item.card ?? 'knight', boughtOnTurn: s.turn.number });
    log(s, `${p.name} finds a development card.`, { [pid]: `You find: ${DEV_NAMES[item.card ?? 'knight']}.` });
  } else {
    p.heldHarbors.push(item.harbor);
    log(s, `${p.name} finds a ${item.harbor === 'any' ? '3:1' : `2:1 ${item.harbor}`} harbor.`);
  }
}

/** Weavers: reaching a village corner sets up trade relations and takes 1 cloth. */
function tradeRelations(s: GameState, pid: string, edge: string) {
  const geo = geometryFor(s);
  for (const [hex, v] of Object.entries(s.scenario.villages)) {
    if (v.relations.includes(pid)) continue;
    if (!geo.edges[edge].corners.some((c) => geo.hexCorners[hex].includes(c))) continue;
    v.relations.push(pid);
    const p = player(s, pid);
    if (v.cloth > 0) {
      v.cloth--;
      p.cloth++;
    }
    log(s, `${p.name} opens trade with a village and takes 1 cloth.`);
  }
}

function pieceArrived(s: GameState, pid: string, edge: string, ship: boolean, moved: boolean) {
  if (!moved) revealFog(s, pid, edge);
  if (ship) pickUp(s, pid, edge);
  tradeRelations(s, pid, edge);
}

// ---------------------------------------------------------------- corsairs

function warships(s: GameState, pid: string) {
  return Object.values(s.ships).filter((x) => x.owner === pid && x.warship).length;
}

/** Own ships ordered by distance (along own ships) from a set of start corners. */
function shipsByDistance(s: GameState, geo: Geometry, pid: string, from: string[]): string[] {
  const dist = new Map<string, number>(from.map((c) => [c, 0]));
  const queue = [...from];
  const order: string[] = [];
  while (queue.length) {
    const c = queue.shift()!;
    for (const e of geo.corners[c].edges) {
      if (s.ships[e]?.owner !== pid || order.includes(e)) continue;
      order.push(e);
      const [a, b] = geo.edges[e].corners;
      const n = a === c ? b : a;
      if (!dist.has(n)) {
        dist.set(n, dist.get(c)! + 1);
        queue.push(n);
      }
    }
  }
  return order;
}

function pirateFleet(s: GameState, d: [number, number], rng: Rng) {
  const cs = s.scenario.corsair;
  if (!cs?.active) return;
  const geo = geometryFor(s);
  const lower = Math.min(d[0], d[1]);
  cs.pos = (cs.pos + lower) % cs.path.length;
  s.board.pirateHex = cs.path[cs.pos];
  log(s, `The pirate fleet sails ${lower} and attacks with strength ${lower}.`);
  const victims = new Set(geo.hexCorners[s.board.pirateHex].map((c) => s.buildings[c]?.owner).filter(Boolean) as string[]);
  for (const pid of victims) {
    const p = player(s, pid);
    const w = warships(s, pid);
    if (w > lower) {
      s.pendingGold[pid] = (s.pendingGold[pid] ?? 0) + 1;
      log(s, `${p.name} beats off the pirates (${w} warships) and takes 1 resource.`);
    } else if (w < lower) {
      const cities = Object.values(s.buildings).filter((b) => b.owner === pid && b.type === 'city').length;
      let lost = 0;
      for (let i = 0; i < 1 + cities; i++) {
        const pool = RESOURCES.flatMap((r) => Array<Resource>(p.hand[r]).fill(r));
        if (!pool.length) break;
        const r = pool[randInt(rng, pool.length)];
        p.hand[r]--;
        s.bank[r]++;
        lost++;
      }
      log(s, `The pirates raid ${p.name}: ${lost} card(s) lost.`);
    } else log(s, `${p.name} holds off the pirates.`);
  }
}

// ---------------------------------------------------------------- wonders

export function wonderClaimable(s: GameState, pid: string, w: WonderId): boolean {
  const sc = s.scenario;
  const slot = sc.wonders[w];
  if (!slot || slot.owner || Object.values(sc.wonders).some((x) => x?.owner === pid)) return false;
  const mine = Object.entries(s.buildings).filter(([, b]) => b.owner === pid);
  const cities = mine.filter(([, b]) => b.type === 'city');
  const geo = geometryFor(s);
  switch (w) {
    case 'wall':
      return mine.some(([c]) => sc.markers.wall.includes(c));
    case 'bridge':
      return mine.some(([c]) => sc.markers.bridge.includes(c));
    case 'theater':
      return cities.length >= 2;
    case 'monument': {
      const harborCorners = new Set(s.board.harbors.flatMap((h) => geo.edges[h.edge].corners));
      return cities.some(([c]) => harborCorners.has(c)) && longestRoute(s, pid) >= 5;
    }
    case 'castle':
      return cities.length >= 1 && victoryPoints(s, pid) >= 6;
  }
}

// ---------------------------------------------------------------- apply

function requireActive(s: GameState, pid: string) {
  if (s.turn.active !== pid) fail('NOT_YOUR_TURN', 'It is not your turn');
}

function requirePhase(s: GameState, ...phases: GameState['phase'][]) {
  if (!phases.includes(s.phase)) fail('WRONG_PHASE', `Not allowed now (${s.phase})`);
}

function validCards(cards: Partial<Hand>) {
  for (const r of Object.keys(cards)) if (!RESOURCES.includes(r as Resource)) fail('INVALID', 'Bad resource');
  for (const r of RESOURCES) {
    const n = cards[r] ?? 0;
    if (!Number.isInteger(n) || n < 0) fail('INVALID', 'Bad card count');
  }
}

/** Can this player build/place during this phase (normal build, or free roads from Road Building)? */
function buildPhaseOk(s: GameState, free: boolean) {
  if (s.phase === 'main') return;
  if (free && s.phase === 'roll') return;
  fail('WRONG_PHASE', 'You cannot build now');
}

/**
 * Apply one action for one player. Returns a new state; never mutates the input.
 * Throws EngineError when the action is illegal.
 */
export function applyAction(state: GameState, pid: string, action: Action, rng: Rng, now = Date.now()): GameState {
  if (state.phase === 'ended') fail('WRONG_PHASE', 'The game is over');
  const s: GameState = structuredClone(state);
  const geo = geometryFor(s);
  const p = player(s, pid);

  switch (action.type) {
    // ---------------- building
    case 'placeSettlement': {
      requireActive(s, pid);
      if (s.phase === 'setup') {
        if (s.setup!.step !== 'settlement') fail('WRONG_PHASE', 'Place a road first');
        if (!legalSettlements(s, pid).includes(action.corner)) fail('ILLEGAL_POSITION', 'Illegal settlement spot');
        s.buildings[action.corner] = { owner: pid, type: 'settlement' };
        p.piecesLeft.settlements--;
        s.setup!.step = 'road';
        s.setup!.lastCorner = action.corner;
        log(s, `${p.name} places a settlement.`);
        for (const h of landHexes(geo, action.corner)) if (h.island !== null && h.island >= 0 && !p.homeRegions.includes(h.island)) p.homeRegions.push(h.island);
        if (s.setup!.index >= s.players.length * s.scenario.resourceRound) {
          // The resource round's settlement: 1 resource per adjacent hex.
          const owed = emptyHand();
          let gold = 0;
          for (const h of geo.corners[action.corner].hexes) {
            const hex = geo.hexes[h];
            const res = PRODUCES[hex.terrain];
            if (res) owed[res]++;
            if (hex.terrain === 'gold') gold++;
          }
          distribute(s, { [pid]: owed });
          if (gold) s.pendingGold = { [pid]: gold };
        }
        updateLongest(s);
        break;
      }
      requireActive(s, pid);
      buildPhaseOk(s, false);
      if (p.piecesLeft.settlements <= 0) fail('NO_PIECES', 'No settlements left — upgrade one to a city first');
      if (!legalSettlements(s, pid).includes(action.corner)) fail('ILLEGAL_POSITION', 'Illegal settlement spot');
      pay(s, p, COSTS.settlement);
      s.buildings[action.corner] = { owner: pid, type: 'settlement' };
      p.piecesLeft.settlements--;
      s.turn.built = true;
      log(s, `${p.name} builds a settlement.`, null, { k: 'build', pid, what: 'settlement' });
      islandBonus(s, pid, action.corner);
      updateLongest(s);
      break;
    }
    case 'placeRoad':
    case 'placeShip': {
      requireActive(s, pid);
      const ship = action.type === 'placeShip';
      const what = ship ? 'ship' : 'road';
      if (s.phase === 'setup') {
        if (s.setup!.step !== 'road') fail('WRONG_PHASE', 'Place a settlement first');
        const legal = ship ? legalShips(s, pid) : legalRoads(s, pid);
        if (!legal.includes(action.edge)) fail(ship && pirateBlocks(s, geo, action.edge) ? 'PIRATE_BLOCKED' : 'ILLEGAL_POSITION', `Illegal ${what} spot`);
        place(s, pid, action.edge, ship);
        log(s, `${p.name} places a ${what}.`);
        pieceArrived(s, pid, action.edge, ship, false);
        updateLongest(s);
        advanceSetup(s);
        break;
      }
      const free = s.turn.freeRoads > 0;
      buildPhaseOk(s, free);
      if ((ship ? p.piecesLeft.ships : p.piecesLeft.roads) <= 0) fail('NO_PIECES', `No ${what}s left`);
      if (ship && pirateBlocks(s, geo, action.edge)) fail('PIRATE_BLOCKED', 'The pirate blocks that edge');
      const legal = ship ? legalShips(s, pid) : legalRoads(s, pid);
      if (!legal.includes(action.edge)) fail('ILLEGAL_POSITION', `Illegal ${what} spot`);
      if (free) s.turn.freeRoads--;
      else pay(s, p, ship ? COSTS.ship : COSTS.road);
      place(s, pid, action.edge, ship);
      s.turn.built = true;
      log(s, `${p.name} builds a ${what}${free ? ' (Road Building)' : ''}.`, null, { k: 'build', pid, what });
      pieceArrived(s, pid, action.edge, ship, false);
      updateLongest(s);
      break;
    }
    case 'moveShip': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      if (s.turn.shipMoved) fail('SHIP_NOT_MOVABLE', 'You already moved a ship this turn');
      if (!movableShips(s, pid).includes(action.from)) fail('SHIP_NOT_MOVABLE', 'That ship cannot move');
      if (pirateBlocks(s, geo, action.to)) fail('PIRATE_BLOCKED', 'The pirate blocks that edge');
      if (!shipMoveTargets(s, pid, action.from).includes(action.to)) fail('ILLEGAL_POSITION', 'Illegal ship spot');
      const sh = s.ships[action.from];
      delete s.ships[action.from];
      s.ships[action.to] = { ...sh };
      s.turn.shipMoved = true;
      log(s, `${p.name} moves a ship.`);
      pieceArrived(s, pid, action.to, true, true);
      updateLongest(s);
      break;
    }
    case 'upgradeCity': {
      requireActive(s, pid);
      buildPhaseOk(s, false);
      const b = s.buildings[action.corner];
      if (!b || b.owner !== pid || b.type !== 'settlement') fail('ILLEGAL_POSITION', 'Not your settlement');
      if (p.piecesLeft.cities <= 0) fail('NO_PIECES', 'No cities left');
      pay(s, p, COSTS.city);
      b.type = 'city';
      p.piecesLeft.cities--;
      p.piecesLeft.settlements++;
      s.turn.built = true;
      log(s, `${p.name} builds a city.`, null, { k: 'build', pid, what: 'city' });
      break;
    }

    // ---------------- dice
    case 'rollDice': {
      requireActive(s, pid);
      requirePhase(s, 'roll');
      const d: [number, number] = [1 + randInt(rng, 6), 1 + randInt(rng, 6)];
      const sum = d[0] + d[1];
      s.turn.dice = d;
      s.turn.rolled = true;
      s.turn.freeRoads = 0;
      s.stats.dice[sum]++;
      log(s, `${p.name} rolls ${d[0]} + ${d[1]} = ${sum}.`, null, { k: 'roll', pid, dice: [d[0], d[1]] });
      s.lastProduction = null;
      pirateFleet(s, d, rng);
      if (sum === 7) {
        s.pendingDiscards = {};
        for (const pl of s.players) {
          const n = handTotal(pl.hand);
          if (n > 7) s.pendingDiscards[pl.id] = Math.floor(n / 2);
        }
        for (const [id, n] of Object.entries(s.pendingDiscards)) log(s, `${name(s, id)} must discard ${n}.`);
        startRobber(s, 'main');
        if (Object.keys(s.pendingDiscards).length) s.phase = 'discard';
      } else {
        produce(s, sum);
      }
      break;
    }
    case 'discard': {
      requirePhase(s, 'discard');
      const need = s.pendingDiscards[pid];
      if (!need) fail('INVALID', 'You do not need to discard');
      validCards(action.cards);
      if (handTotal(action.cards) !== need) fail('INVALID', `Discard exactly ${need} cards`);
      if (!canAfford(p.hand, action.cards)) fail('INSUFFICIENT_RESOURCES', 'You do not have those cards');
      pay(s, p, action.cards);
      delete s.pendingDiscards[pid];
      log(s, `${p.name} discards ${need} cards.`, { [pid]: `You discard ${fmtHand(action.cards)}.` }, { k: 'discard', pid, count: need });
      if (!Object.keys(s.pendingDiscards).length) startRobber(s, s.robber?.returnTo ?? 'main');
      break;
    }
    case 'chooseGold': {
      requirePhase(s, 'goldChoice');
      const need = s.pendingGold[pid];
      if (!need) fail('INVALID', 'You have no gold to choose');
      validCards(action.cards);
      if (handTotal(action.cards) !== need) fail('INVALID', `Choose exactly ${need}`);
      const prod = (s.pendingProduction ??= {});
      const h = (prod[pid] ??= emptyHand());
      for (const r of RESOURCES) h[r] += action.cards[r] ?? 0;
      delete s.pendingGold[pid];
      if (!Object.keys(s.pendingGold).length) {
        distribute(s, prod);
        s.pendingProduction = null;
        s.phase = s.goldReturn;
      }
      break;
    }
    case 'moveRobber': {
      requireActive(s, pid);
      requirePhase(s, 'moveRobber');
      const t = robberTargets(s);
      const kind = t.robber.includes(action.hex) ? 'robber' : t.pirate.includes(action.hex) ? 'pirate' : null;
      if (!kind) fail('ILLEGAL_POSITION', 'The robber must move to another hex');
      if (kind === 'robber') s.board.robberHex = action.hex;
      else s.board.pirateHex = action.hex;
      log(s, `${p.name} moves the ${kind}.`, null, { k: 'robber', pid, hex: action.hex, piece: kind! });
      const cands = stealCandidates(s, action.hex, kind!);
      const clothChoice = kind === 'pirate' && cands.some((c) => player(s, c).cloth > 0);
      if (cands.length === 0) finishRobber(s);
      else if (cands.length === 1 && !clothChoice) {
        doSteal(s, cands[0], rng);
        finishRobber(s);
      } else {
        s.robber!.candidates = cands;
        s.robber!.target = kind!;
        s.phase = 'steal';
      }
      break;
    }
    case 'steal': {
      requireActive(s, pid);
      requirePhase(s, 'steal');
      if (!s.robber!.candidates.includes(action.target)) fail('INVALID', 'You cannot steal from that player');
      doSteal(s, action.target, rng, action.take);
      finishRobber(s);
      break;
    }

    // ---------------- development cards
    case 'buyDevCard': {
      requireActive(s, pid);
      buildPhaseOk(s, false);
      if (!s.devDeck.length) fail('INVALID', 'The development deck is empty');
      pay(s, p, COSTS.devCard);
      const card = s.devDeck.pop()!;
      p.devCards.push({ type: card, boughtOnTurn: s.turn.number });
      s.turn.built = true;
      log(s, `${p.name} buys a development card.`, { [pid]: `You buy: ${DEV_NAMES[card]}.` }, { k: 'devBuy', pid });
      break;
    }
    case 'playDevCard': {
      requireActive(s, pid);
      requirePhase(s, 'roll', 'main');
      if (s.turn.devPlayed) fail('INVALID', 'Only one development card per turn');
      const idx = p.devCards.findIndex((d) => d.type === action.card && d.boughtOnTurn < s.turn.number);
      if (idx < 0) fail('INVALID', 'You have no playable card of that type');
      const phaseNow = s.phase as 'roll' | 'main';
      switch (action.card) {
        case 'knight':
          p.knightsPlayed++;
          if (s.scenario.corsair) {
            // A Knight arms the normal ship nearest your starting settlement.
            const starts = Object.keys(s.buildings).filter((c) => s.buildings[c].owner === pid);
            const ship = shipsByDistance(s, geo, pid, starts).find((e) => !s.ships[e].warship);
            if (!ship) fail('INVALID', 'You have no ship to turn into a warship');
            s.ships[ship!].warship = true;
            log(s, `${p.name} plays a Knight: a ship becomes a warship.`, null, { k: 'devPlay', pid, card: 'knight' });
            break;
          }
          log(s, `${p.name} plays a Knight.`, null, { k: 'devPlay', pid, card: 'knight' });
          updateArmy(s, pid);
          startRobber(s, phaseNow);
          break;
        case 'roadBuilding': {
          const pieces = p.piecesLeft.roads + p.piecesLeft.ships;
          if (!pieces) fail('NO_PIECES', 'No roads or ships left');
          s.turn.freeRoads = Math.min(2, pieces);
          log(s, `${p.name} plays Road Building.`, null, { k: 'devPlay', pid, card: 'roadBuilding' });
          break;
        }
        case 'yearOfPlenty': {
          const rs = action.resources ?? [];
          if (rs.length !== 2 || !rs.every((r) => RESOURCES.includes(r))) fail('INVALID', 'Choose 2 resources');
          const want = emptyHand();
          for (const r of rs) want[r]++;
          if (!RESOURCES.every((r) => s.bank[r] >= want[r])) fail('INSUFFICIENT_RESOURCES', 'The bank does not have those');
          for (const r of rs) giveFromBank(s, p, r, 1);
          log(s, `${p.name} plays Year of Plenty and takes ${fmtHand(want)}.`, null, { k: 'plenty', pid, hand: nonZero(want) });
          break;
        }
        case 'monopoly': {
          const r = action.resource;
          if (!r || !RESOURCES.includes(r)) fail('INVALID', 'Name a resource');
          let total = 0;
          const from: Record<string, number> = {};
          for (const o of s.players) {
            if (o.id === pid) continue;
            if (o.hand[r!]) from[o.id] = o.hand[r!];
            total += o.hand[r!];
            p.hand[r!] += o.hand[r!];
            o.hand[r!] = 0;
          }
          log(s, `${p.name} plays Monopoly on ${r} and collects ${total}.`, null, { k: 'monopoly', pid, res: r!, from });
          break;
        }
        default:
          fail('INVALID', 'That card cannot be played');
      }
      p.devCards.splice(idx, 1);
      s.turn.devPlayed = true;
      break;
    }
    case 'placeHarbor': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      if (!harborSpots(s, pid).includes(action.edge)) fail('ILLEGAL_POSITION', 'A harbor must go next to your coastal settlement, not touching another harbor');
      const type = p.heldHarbors.shift()!;
      s.board.harbors.push({ edge: action.edge, type });
      log(s, `${p.name} places a ${type === 'any' ? '3:1' : `2:1 ${type}`} harbor.`);
      break;
    }
    case 'claimWonder': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      if (!wonderClaimable(s, pid, action.wonder)) fail('INVALID', 'You cannot claim that wonder');
      pay(s, p, WONDERS[action.wonder].start);
      s.scenario.wonders[action.wonder] = { owner: pid, level: 0 };
      s.turn.built = true;
      log(s, `${p.name} starts the ${WONDERS[action.wonder].name}.`);
      break;
    }
    case 'buildWonder': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      const entry = (Object.entries(s.scenario.wonders) as [WonderId, { owner: string | null; level: number }][]).find(([, w]) => w.owner === pid);
      if (!entry) fail('INVALID', 'Claim a wonder first');
      const [wid, w] = entry!;
      if (w.level >= WONDER_LEVELS) fail('INVALID', 'Your wonder is complete');
      pay(s, p, WONDERS[wid].level);
      w.level++;
      s.turn.built = true;
      log(s, `${p.name} builds level ${w.level} of the ${WONDERS[wid].name}.`);
      break;
    }
    case 'attackFortress': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      const f = corsairFortress(s, pid);
      if (!f || f.captured || !Object.keys(s.ships).some((e) => s.ships[e].owner === pid && geo.edges[e].corners.includes(f.corner)))
        fail('INVALID', 'Your ships have not reached your stronghold');
      const strength = 1 + randInt(rng, 6);
      const w = warships(s, pid);
      if (w > strength) {
        f!.lairs--;
        log(s, `${p.name} attacks the stronghold (${w} warships vs ${strength}) and destroys a lair.`);
      } else {
        const lose = w < strength ? 2 : 1;
        const order = shipsByDistance(s, geo, pid, [f!.corner]).slice(0, lose);
        for (const e of order) {
          delete s.ships[e];
          p.piecesLeft.ships++;
        }
        log(s, `${p.name} attacks the stronghold (${w} warships vs ${strength}) and loses ${order.length} ship(s).`);
      }
      if (f!.lairs <= 0) {
        f!.captured = true;
        s.buildings[f!.corner] = { owner: pid, type: 'settlement' };
        log(s, `${p.name} captures their corsair stronghold!`);
        const cs = s.scenario.corsair!;
        if (cs.fortresses.every((x) => x.captured)) {
          cs.active = false;
          s.board.pirateHex = null;
          log(s, 'Every stronghold has fallen: the pirate fleet leaves.');
        }
      }
      checkWin(s);
      if (s.phase !== 'ended') nextTurn(s, pid, now);
      break;
    }
    case 'skipFreeRoads': {
      requireActive(s, pid);
      s.turn.freeRoads = 0;
      break;
    }

    // ---------------- trading
    case 'offerTrade': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      if (s.settings.separatePhases && s.turn.built) fail('WRONG_PHASE', 'Trading is over once you build');
      validCards(action.give);
      validCards(action.receive);
      checkTradeShape(action.give, action.receive);
      if (!canAfford(p.hand, action.give)) fail('INSUFFICIENT_RESOURCES', 'You do not have those cards');
      const others = s.players.filter((o) => o.id !== pid).map((o) => o.id);
      const to = action.to === 'all' ? others : action.to.filter((id) => others.includes(id));
      if (!to.length) fail('INVALID', 'Choose who to trade with');
      const offer = {
        id: s.nextOfferId++, from: pid, to, give: fullHand(action.give), receive: fullHand(action.receive),
        responses: {}, counterTo: null,
      };
      s.tradeOffers.push(offer);
      log(s, `${p.name} offers ${fmtHand(offer.give)} for ${fmtHand(offer.receive)}.`, null, { k: 'offer', pid });
      break;
    }
    case 'respondTrade': {
      requirePhase(s, 'main');
      const o = s.tradeOffers.find((x) => x.id === action.offerId) ?? fail('INVALID', 'No such offer');
      if (!o.to.includes(pid)) fail('INVALID', 'That offer is not for you');
      if (action.response === 'accept' && !canAfford(p.hand, o.receive)) fail('INSUFFICIENT_RESOURCES', 'You do not have those cards');
      if (o.counterTo !== null && action.response === 'accept') {
        // The active player accepting a counter-offer completes the trade at once.
        executeTrade(s, o.from, pid, o.give, o.receive);
        s.tradeOffers = s.tradeOffers.filter((x) => x.id !== o.id && x.id !== o.counterTo);
        break;
      }
      o.responses[pid] = action.response;
      log(s, `${p.name} ${action.response === 'accept' ? 'accepts' : 'declines'} ${name(s, o.from)}'s offer.`);
      if (o.counterTo !== null) s.tradeOffers = s.tradeOffers.filter((x) => x.id !== o.id);
      break;
    }
    case 'counterTrade': {
      requirePhase(s, 'main');
      const o = s.tradeOffers.find((x) => x.id === action.offerId) ?? fail('INVALID', 'No such offer');
      if (!o.to.includes(pid) || o.from !== s.turn.active) fail('INVALID', 'You can only counter the active player');
      validCards(action.give);
      validCards(action.receive);
      checkTradeShape(action.give, action.receive);
      if (!canAfford(p.hand, action.give)) fail('INSUFFICIENT_RESOURCES', 'You do not have those cards');
      o.responses[pid] = 'counter';
      s.tradeOffers.push({
        id: s.nextOfferId++, from: pid, to: [s.turn.active], give: fullHand(action.give), receive: fullHand(action.receive),
        responses: {}, counterTo: o.id,
      });
      log(s, `${p.name} counters: ${fmtHand(action.give)} for ${fmtHand(action.receive)}.`);
      break;
    }
    case 'cancelTrade': {
      const o = s.tradeOffers.find((x) => x.id === action.offerId) ?? fail('INVALID', 'No such offer');
      if (o.from !== pid) fail('INVALID', 'Not your offer');
      s.tradeOffers = s.tradeOffers.filter((x) => x.id !== o.id);
      break;
    }
    case 'confirmTrade': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      const o = s.tradeOffers.find((x) => x.id === action.offerId) ?? fail('INVALID', 'No such offer');
      if (o.from !== pid) fail('INVALID', 'Not your offer');
      if (o.responses[action.with] !== 'accept') fail('INVALID', 'That player has not accepted');
      executeTrade(s, pid, action.with, o.give, o.receive);
      s.tradeOffers = s.tradeOffers.filter((x) => x.id !== o.id);
      break;
    }
    case 'bankTrade': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      if (s.settings.separatePhases && s.turn.built) fail('WRONG_PHASE', 'Trading is over once you build');
      const { give, receive } = action;
      if (!RESOURCES.includes(give) || !RESOURCES.includes(receive) || give === receive) fail('INVALID', 'Bad trade');
      const rate = harborRates(s, pid)[give];
      if (p.hand[give] < rate) fail('INSUFFICIENT_RESOURCES', `You need ${rate} ${give}`);
      if (s.bank[receive] < 1) fail('INSUFFICIENT_RESOURCES', `The bank has no ${receive}`);
      p.hand[give] -= rate;
      s.bank[give] += rate;
      s.bank[receive]--;
      p.hand[receive]++;
      log(s, `${p.name} trades ${rate} ${give} with the bank for 1 ${receive}.`, null, { k: 'bank', pid, give, rate, get: receive });
      break;
    }

    // ---------------- end of turn
    case 'endTurn': {
      requireActive(s, pid);
      requirePhase(s, 'main');
      nextTurn(s, pid, now);
      break;
    }
    default:
      fail('INVALID', 'Unknown action');
  }

  if (Object.keys(s.pendingGold).length && s.phase !== 'goldChoice' && s.phase !== 'ended') {
    s.goldReturn = s.phase;
    s.pendingProduction ??= {};
    s.phase = 'goldChoice';
  }
  checkWin(s);
  s.version++;
  return s;
}

function nextTurn(s: GameState, pid: string, now: number) {
  // Weavers: 5+ empty villages at the end of a turn ends the game.
  const vs = Object.values(s.scenario.villages);
  if (vs.length && vs.filter((v) => v.cloth === 0).length >= 5) {
    const best = s.players.slice().sort((a, b) => victoryPoints(s, b.id) - victoryPoints(s, a.id) || b.cloth - a.cloth)[0];
    endGame(s, best.id, ' — the villages are empty; most VP');
    return;
  }
  const i = s.players.findIndex((x) => x.id === pid);
  const next = s.players[(i + 1) % s.players.length];
  s.tradeOffers = [];
  s.turn = {
    number: s.turn.number + 1, active: next.id, rolled: false, devPlayed: false, dice: null,
    shipMoved: false, freeRoads: 0, built: false, startedAt: now,
  };
  s.phase = 'roll';
  log(s, `${next.name}'s turn.`, null, { k: 'turn', pid: next.id });
}

function place(s: GameState, pid: string, edge: string, ship: boolean) {
  const p = player(s, pid);
  if (ship) {
    s.ships[edge] = { owner: pid, builtOnTurn: s.turn.number };
    p.piecesLeft.ships--;
  } else {
    s.roads[edge] = pid;
    p.piecesLeft.roads--;
  }
}

function checkTradeShape(give: Partial<Hand>, receive: Partial<Hand>) {
  if (!handTotal(give) || !handTotal(receive)) fail('INVALID', 'Both sides must give something (no gifts)');
  for (const r of RESOURCES) if ((give[r] ?? 0) > 0 && (receive[r] ?? 0) > 0) fail('INVALID', 'You cannot trade like for like');
}

function executeTrade(s: GameState, a: string, b: string, aGives: Hand, aGets: Hand) {
  const pa = player(s, a);
  const pb = player(s, b);
  if (!canAfford(pa.hand, aGives)) fail('INSUFFICIENT_RESOURCES', `${pa.name} no longer has those cards`);
  if (!canAfford(pb.hand, aGets)) fail('INSUFFICIENT_RESOURCES', `${pb.name} no longer has those cards`);
  for (const r of RESOURCES) {
    pa.hand[r] += aGets[r] - aGives[r];
    pb.hand[r] += aGives[r] - aGets[r];
  }
  log(s, `${pa.name} and ${pb.name} trade: ${fmtHand(aGives)} for ${fmtHand(aGets)}.`, null, { k: 'trade', a, b, aGives: nonZero(aGives), aGets: nonZero(aGets) });
}

export const DEV_NAMES: Record<DevCard, string> = {
  knight: 'Knight',
  vp: 'Victory Point',
  roadBuilding: 'Road Building',
  yearOfPlenty: 'Year of Plenty',
  monopoly: 'Monopoly',
};
