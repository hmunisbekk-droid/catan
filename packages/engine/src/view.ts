import {
  harborRates,
  harborSpots,
  wonderClaimable,
  legalCities,
  legalRoads,
  legalSettlements,
  legalShips,
  movableShips,
  robberTargets,
  shipMoveTargets,
  victoryPoints,
  vpBreakdown,
} from './rules';
import { geometryFor } from './geometry';
import { WONDERS, WONDER_LEVELS } from './scenarios';
import { handTotal, type GameState, type Hand, type Resource, type TradeOffer, type DevCard, type WonderId, type LogFx } from './types';

export interface PublicPlayer {
  id: string;
  name: string;
  color: GameState['players'][number]['color'];
  /** Only for the viewer themself (and for everyone once the game has ended). */
  hand: Hand | null;
  handCount: number;
  devCards: { type: DevCard; boughtOnTurn: number }[] | null;
  devCount: number;
  knightsPlayed: number;
  piecesLeft: GameState['players'][number]['piecesLeft'];
  islandBonuses: number[];
  publicVP: number;
  /** Total VP including hidden VP cards: only for the viewer, or at game end. */
  vp: number | null;
  breakdown: ReturnType<typeof vpBreakdown> | null;
  longest: number;
  resourcesGained: number;
  vpTokens: number;
  cloth: number;
  heldHarbors: (Resource | 'any')[];
  homeRegions: number[];
}

export interface LegalMoves {
  settlements: string[];
  roads: string[];
  ships: string[];
  cities: string[];
  robber: string[];
  pirate: string[];
  movableShips: string[];
  shipTargets: Record<string, string[]>;
  rates: Record<Resource, number>;
  harborSpots: string[];
  claimableWonders: WonderId[];
  canBuildWonder: boolean;
  canAttackFortress: boolean;
}

export type GameView = Omit<GameState, 'players' | 'devDeck' | 'log' | 'tradeOffers'> & {
  players: PublicPlayer[];
  devDeckCount: number;
  log: { n: number; text: string; fx?: LogFx }[];
  tradeOffers: TradeOffer[];
  me: string | null;
  legal: LegalMoves | null;
};

const EMPTY: LegalMoves = {
  settlements: [], roads: [], ships: [], cities: [], robber: [], pirate: [],
  movableShips: [], shipTargets: {}, rates: { brick: 4, lumber: 4, wool: 4, grain: 4, ore: 4 },
  harborSpots: [], claimableWonders: [], canBuildWonder: false, canAttackFortress: false,
};

export function legalMoves(s: GameState, pid: string): LegalMoves {
  const out = legalPositions(s, pid);
  const left = s.players.find((p) => p.id === pid)?.piecesLeft;
  if (left) {
    if (!left.roads) out.roads = [];
    if (!left.ships) out.ships = [];
    if (!left.settlements) out.settlements = [];
    if (!left.cities) out.cities = [];
  }
  return out;
}

function legalPositions(s: GameState, pid: string): LegalMoves {
  if (s.phase === 'ended' || s.turn.active !== pid) return { ...EMPTY };
  const out: LegalMoves = { ...EMPTY, rates: harborRates(s, pid), shipTargets: {} };
  if (s.phase === 'setup') {
    if (s.setup!.step === 'settlement') out.settlements = legalSettlements(s, pid);
    else {
      out.roads = legalRoads(s, pid);
      out.ships = legalShips(s, pid);
    }
    return out;
  }
  if (s.phase === 'moveRobber') {
    const t = robberTargets(s);
    out.robber = t.robber;
    out.pirate = t.pirate;
    return out;
  }
  const free = s.turn.freeRoads > 0;
  if (s.phase === 'main' || (s.phase === 'roll' && free)) {
    out.roads = legalRoads(s, pid);
    out.ships = legalShips(s, pid);
    if (s.phase === 'main' && !free) {
      out.settlements = legalSettlements(s, pid);
      out.cities = legalCities(s, pid);
      if (!s.turn.shipMoved) {
        out.movableShips = movableShips(s, pid);
        for (const e of out.movableShips) out.shipTargets[e] = shipMoveTargets(s, pid, e);
        out.movableShips = out.movableShips.filter((e) => out.shipTargets[e].length > 0);
      }
      out.harborSpots = harborSpots(s, pid);
      out.claimableWonders = (Object.keys(s.scenario.wonders) as WonderId[]).filter((w) => wonderClaimable(s, pid, w));
      const mine = Object.entries(s.scenario.wonders).find(([, w]) => w?.owner === pid);
      out.canBuildWonder = !!mine && mine[1]!.level < WONDER_LEVELS;
      const f = s.scenario.corsair?.fortresses.find((x) => x.owner === pid);
      if (f && !f.captured) {
        const geo = geometryFor(s);
        out.canAttackFortress = Object.keys(s.ships).some((e) => s.ships[e].owner === pid && geo.edges[e].corners.includes(f.corner));
      }
    }
  }
  return out;
}

/** Log lines sent to players: enough to read back, without growing every update forever. */
export const VIEW_LOG_LINES = 300;

/**
 * What one viewer may see. Opponents' hands and dev cards become counts; the
 * deck order is never sent; private log lines are replaced per viewer.
 * `viewer` null = spectator.
 */
export function viewFor(s: GameState, viewer: string | null): GameView {
  const ended = s.phase === 'ended';
  const { devDeck, log, players, tradeOffers, ...rest } = s;
  const pub = structuredClone(rest);
  // Hidden stacks and face-down items never leave the server.
  if (pub.scenario.fog) pub.scenario.fog = { stack: pub.scenario.fog.stack.map(() => 'fog'), discs: pub.scenario.fog.discs.map(() => 0) };
  for (const item of Object.values(pub.scenario.seaItems)) if (item.kind === 'dev') delete item.card;
  return {
    ...pub,
    devDeckCount: devDeck.length,
    me: viewer,
    legal: viewer ? legalMoves(s, viewer) : null,
    tradeOffers: structuredClone(tradeOffers),
    log: log.slice(-VIEW_LOG_LINES).map((l) => ({
      n: l.n,
      text: (viewer && l.private?.[viewer]) || l.text,
      ...(l.fx ? { fx: fxFor(l.fx, viewer) } : {}),
    })),
    players: players.map((p) => {
      const mine = p.id === viewer || ended;
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        hand: mine ? { ...p.hand } : null,
        handCount: handTotal(p.hand),
        devCards: mine ? p.devCards.map((d) => ({ ...d })) : null,
        devCount: p.devCards.length,
        knightsPlayed: p.knightsPlayed,
        piecesLeft: { ...p.piecesLeft },
        islandBonuses: [...p.islandBonuses],
        publicVP: victoryPoints(s, p.id, false),
        vp: mine ? victoryPoints(s, p.id, true) : null,
        breakdown: mine ? vpBreakdown(s, p.id) : null,
        longest: s.longest.lengths[p.id] ?? 0,
        resourcesGained: p.resourcesGained,
        vpTokens: p.vpTokens,
        cloth: p.cloth,
        heldHarbors: [...p.heldHarbors],
        homeRegions: [...p.homeRegions],
      };
    }),
  };
}

/** A stolen resource card is shown only to the thief and the victim (cloth is public). */
function fxFor(fx: LogFx, viewer: string | null): LogFx {
  if (fx.k !== 'steal' || !fx.res || fx.res === 'cloth') return fx;
  if (viewer === fx.from || viewer === fx.to) return fx;
  const { res: _hidden, ...rest } = fx;
  return rest;
}
