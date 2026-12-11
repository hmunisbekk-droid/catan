export type Resource = 'brick' | 'lumber' | 'wool' | 'grain' | 'ore';
export const RESOURCES: Resource[] = ['brick', 'lumber', 'wool', 'grain', 'ore'];

export type Terrain = 'hills' | 'forest' | 'pasture' | 'fields' | 'mountains' | 'desert' | 'gold' | 'sea' | 'fog' | 'village';
export const PRODUCES: Partial<Record<Terrain, Resource>> = {
  hills: 'brick',
  forest: 'lumber',
  pasture: 'wool',
  fields: 'grain',
  mountains: 'ore',
};

export type DevCard = 'knight' | 'vp' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly';
export type Mode = 'base' | 'seas' | 'isles' | 'fog' | 'sands' | 'tribe' | 'weavers' | 'corsairs' | 'wonders' | 'uncharted';
export type WonderId = 'wall' | 'bridge' | 'theater' | 'monument' | 'castle';
export type SeaItem = { kind: 'vp' } | { kind: 'dev'; card?: DevCard } | { kind: 'harbor'; harbor: Resource | 'any' };

export interface CorsairState {
  /** Sea hexes the pirate fleet sails along, in order. */
  path: string[];
  pos: number;
  /** False once every fortress is captured: the pirate leaves the game. */
  active: boolean;
  /** Sea hexes where each player's ships must form one unbranched line toward their fortress. */
  waters: string[];
  fortresses: { owner: string; corner: string; beachhead: string; lairs: number; captured: boolean }[];
}

/** Per-scenario rules and pieces (section 4.15–4.21). */
export interface ScenarioState {
  /** Regions (hex.island) where set-up settlements may go; null = anywhere. */
  setupRegions: number[] | null;
  /** Regions where no settlement may ever be built. */
  noSettleRegions: number[];
  /** 'fixed': home = setupRegions; 'perPlayer': home = regions of that player's set-up settlements. */
  homeMode: 'fixed' | 'perPlayer';
  /** VP for a player's first settlement in each region outside their home (0 = none). */
  regionBonus: number;
  setupRounds: number;
  /** Set-up round (0-based) whose settlement pays starting resources. */
  resourceRound: number;
  noLongest: boolean;
  noArmy: boolean;
  hasRobber: boolean;
  hasPirate: boolean;
  /** Settlements only next to a numbered hex; robber only on numbered hexes. */
  numberedOnly: boolean;
  robberBanned: string[];
  /** Hidden hex and number stacks (never sent to clients). */
  fog: { stack: Terrain[]; discs: number[] } | null;
  seaItems: Record<string, SeaItem>;
  villages: Record<string, { cloth: number; relations: string[] }>;
  clothSupply: number;
  markers: { wall: string[]; bridge: string[]; noSetup: string[] };
  wonders: Partial<Record<WonderId, { owner: string | null; level: number }>>;
  corsair: CorsairState | null;
}
export type Color = 'red' | 'blue' | 'white' | 'orange';
export const COLORS: Color[] = ['red', 'blue', 'white', 'orange'];
export type Hand = Record<Resource, number>;

export interface Hex {
  id: string;
  q: number;
  r: number;
  terrain: Terrain;
  number: number | null;
  /** Island id for land hexes (0 = main / home island). */
  island: number | null;
}

export interface Harbor {
  edge: string;
  type: Resource | 'any';
}

export interface GameSettings {
  mode: Mode;
  /** Number-token placement for variable setup. */
  tokenMethod: 'alphabetical' | 'random';
  /** Beginner option: all trading before any building. */
  separatePhases: boolean;
  /** Seconds per turn, 0 = off. */
  turnTimer: 0 | 60 | 90 | 120;
}

export interface PlayerState {
  id: string;
  name: string;
  color: Color;
  hand: Hand;
  devCards: { type: DevCard; boughtOnTurn: number }[];
  knightsPlayed: number;
  piecesLeft: { roads: number; settlements: number; cities: number; ships: number };
  /** Islands (by id) on which this player already got the first-settlement bonus. */
  islandBonuses: number[];
  /** Regions of this player's set-up settlements (per-player home islands). */
  homeRegions: number[];
  vpTokens: number;
  cloth: number;
  /** Harbors picked up at sea, waiting to be placed (Lost Coast). */
  heldHarbors: (Resource | 'any')[];
  resourcesGained: number;
}

export interface TradeOffer {
  id: number;
  from: string;
  to: string[];
  /** What `from` gives. */
  give: Hand;
  /** What `from` receives. */
  receive: Hand;
  responses: Record<string, 'accept' | 'decline' | 'counter'>;
  /** Set when this offer is a counter to another one. */
  counterTo: number | null;
}

export type Phase = 'setup' | 'roll' | 'discard' | 'moveRobber' | 'steal' | 'goldChoice' | 'main' | 'ended';

/**
 * What a log line did, for the client to animate and draw icons. A stolen card's
 * resource is only sent to the thief and the victim (see view.ts).
 */
export type LogFx =
  | { k: 'roll'; pid: string; dice: [number, number] }
  | { k: 'gain'; pid: string; hand: Partial<Hand> }
  | { k: 'steal'; from: string; to: string; res?: Resource | 'cloth' }
  | { k: 'discard'; pid: string; count: number }
  | { k: 'robber'; pid: string; hex: string; piece: 'robber' | 'pirate' }
  | { k: 'build'; pid: string; what: 'road' | 'ship' | 'settlement' | 'city' }
  | { k: 'devBuy'; pid: string }
  | { k: 'devPlay'; pid: string; card: DevCard }
  | { k: 'plenty'; pid: string; hand: Partial<Hand> }
  | { k: 'monopoly'; pid: string; res: Resource; from: Record<string, number> }
  | { k: 'bank'; pid: string; give: Resource; rate: number; get: Resource }
  | { k: 'trade'; a: string; b: string; aGives: Partial<Hand>; aGets: Partial<Hand> }
  | { k: 'offer'; pid: string }
  | { k: 'turn'; pid: string }
  | { k: 'award'; pid: string | null }
  | { k: 'win'; pid: string };

export interface LogEntry {
  n: number;
  text: string;
  /** Text shown only to the listed players instead of `text`. */
  private?: Record<string, string>;
  fx?: LogFx;
}

export interface GameState {
  id: string;
  version: number;
  mode: Mode;
  settings: GameSettings;
  vpTarget: number;
  phase: Phase;
  board: {
    hexes: Hex[];
    harbors: Harbor[];
    robberHex: string | null;
    pirateHex: string | null;
    /** Bumped whenever a hex changes (fog reveals), so cached geometry is rebuilt. */
    rev: number;
  };
  players: PlayerState[];
  buildings: Record<string, { owner: string; type: 'settlement' | 'city' }>;
  roads: Record<string, string>;
  ships: Record<string, { owner: string; builtOnTurn: number; warship?: boolean }>;
  bank: Hand;
  devDeck: DevCard[];
  setup: { order: string[]; index: number; step: 'settlement' | 'road'; lastCorner: string | null } | null;
  turn: {
    number: number;
    active: string;
    rolled: boolean;
    devPlayed: boolean;
    dice: [number, number] | null;
    shipMoved: boolean;
    freeRoads: number;
    built: boolean;
    startedAt: number;
  };
  robber: { returnTo: 'roll' | 'main'; candidates: string[]; target: 'robber' | 'pirate' } | null;
  pendingDiscards: Record<string, number>;
  pendingGold: Record<string, number>;
  pendingProduction: Record<string, Hand> | null;
  goldReturn: Phase;
  tradeOffers: TradeOffer[];
  nextOfferId: number;
  longest: { holder: string | null; lengths: Record<string, number> };
  largestArmy: { holder: string | null };
  lastProduction: { n: number; gains: Record<string, Hand> } | null;
  stats: { dice: number[] };
  log: LogEntry[];
  scenario: ScenarioState;
  winner: string | null;
}

export type Action =
  | { type: 'placeSettlement'; corner: string }
  | { type: 'placeRoad'; edge: string }
  | { type: 'placeShip'; edge: string }
  | { type: 'moveShip'; from: string; to: string }
  | { type: 'upgradeCity'; corner: string }
  | { type: 'rollDice' }
  | { type: 'discard'; cards: Partial<Hand> }
  | { type: 'chooseGold'; cards: Partial<Hand> }
  | { type: 'moveRobber'; hex: string }
  | { type: 'steal'; target: string; take?: 'resource' | 'cloth' }
  | { type: 'placeHarbor'; edge: string }
  | { type: 'claimWonder'; wonder: WonderId }
  | { type: 'buildWonder' }
  | { type: 'attackFortress' }
  | { type: 'buyDevCard' }
  | { type: 'playDevCard'; card: 'knight' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly'; resources?: Resource[]; resource?: Resource }
  | { type: 'skipFreeRoads' }
  | { type: 'offerTrade'; give: Partial<Hand>; receive: Partial<Hand>; to: string[] | 'all' }
  | { type: 'respondTrade'; offerId: number; response: 'accept' | 'decline' }
  | { type: 'counterTrade'; offerId: number; give: Partial<Hand>; receive: Partial<Hand> }
  | { type: 'cancelTrade'; offerId: number }
  | { type: 'confirmTrade'; offerId: number; with: string }
  | { type: 'bankTrade'; give: Resource; receive: Resource }
  | { type: 'endTurn' };

export type ErrorCode =
  | 'NOT_YOUR_TURN'
  | 'WRONG_PHASE'
  | 'INSUFFICIENT_RESOURCES'
  | 'ILLEGAL_POSITION'
  | 'NO_PIECES'
  | 'PIRATE_BLOCKED'
  | 'SHIP_NOT_MOVABLE'
  | 'INVALID'
  | 'STALE_VERSION';

export class EngineError extends Error {
  constructor(public code: ErrorCode, message: string) {
    super(message);
  }
}

export const COSTS = {
  road: { brick: 1, lumber: 1 },
  settlement: { brick: 1, lumber: 1, wool: 1, grain: 1 },
  city: { ore: 3, grain: 2 },
  devCard: { ore: 1, wool: 1, grain: 1 },
  ship: { lumber: 1, wool: 1 },
} satisfies Record<string, Partial<Hand>>;

export const emptyHand = (): Hand => ({ brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 });
export const handTotal = (h: Partial<Hand>) => RESOURCES.reduce((s, r) => s + (h[r] ?? 0), 0);
export const fullHand = (h: Partial<Hand>): Hand => {
  const out = emptyHand();
  for (const r of RESOURCES) out[r] = h[r] ?? 0;
  return out;
};

export type Rng = () => number;
