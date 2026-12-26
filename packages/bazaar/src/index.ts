// Bazaar: an original Silk Road trading game for 2–6 players.
//
// Twenty-four spaces round a market: eight guilds of two stalls, four fortune spaces and four
// corners (the Caravanserai where each lap pays out, the Teahouse, the Oasis well and Customs).
// Buy stalls, own both stalls of a guild to double the rent and build it up, trade with the
// others. Anyone who cannot pay sells off what they have, and is out if that is not enough.
// The last merchant standing wins, or the richest when the agreed number of rounds is up.
//
// Pure functions over plain data: the server keeps the State and sends everyone the View.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const BOARD_SIZE = 24;
export const START_CASH = 1500;
export const LAP_PAY = 200;
export const CUSTOMS_FEE = 100;
export const MAX_LEVEL = 3;
export const BOT_MS = Number(globalThis.process?.env?.BOT_DELAY_MS ?? 900);

export const GUILDS = ['spices', 'bread', 'pottery', 'copper', 'silk', 'carpets', 'jewels', 'gold'] as const;
export type Guild = (typeof GUILDS)[number];
export type Corner = 'start' | 'teahouse' | 'oasis' | 'customs';

export type Space =
  | { kind: 'stall'; guild: Guild; second: boolean; price: number; rent: number; build: number }
  | { kind: 'fortune' }
  | { kind: 'corner'; corner: Corner };

const CORNERS: Corner[] = ['start', 'teahouse', 'oasis', 'customs'];

/** The board, built once: each side is corner, stall, stall, fortune, stall, stall. */
export const BOARD: Space[] = (() => {
  const b: Space[] = [];
  let g = 0;
  const stall = (second: boolean): Space => {
    const guild = GUILDS[g];
    const price = 60 + g * 30 + (second ? 20 : 0);
    return { kind: 'stall', guild, second, price, rent: Math.round(price / 12), build: Math.round(price / 20) * 10 };
  };
  for (let side = 0; side < 4; side++) {
    b.push({ kind: 'corner', corner: CORNERS[side] });
    b.push(stall(false), stall(true));
    g++;
    b.push({ kind: 'fortune' });
    b.push(stall(false), stall(true));
    g++;
  }
  return b;
})();

export const stallsOf = (guild: Guild) => BOARD.flatMap((sp, i) => (sp.kind === 'stall' && sp.guild === guild ? [i] : []));
export const OASIS = BOARD.findIndex((s) => s.kind === 'corner' && s.corner === 'oasis');
export const TEAHOUSE = BOARD.findIndex((s) => s.kind === 'corner' && s.corner === 'teahouse');

/** Rent for a stall: base, doubled with the whole guild, then much more for each building. */
const LEVEL_TIMES = [1, 5, 12, 25];

export const FORTUNES = [
  'debt', // a merchant repays you: +100
  'camel', // your camel needs care: pay 50 to the well
  'tailwind', // move ahead 3
  'bandits', // pay 25 for each building you own
  'festival', // collect 20 from each player
  'caravan', // ride to the Caravanserai and collect the lap pay
  'sandstorm', // miss your next turn
  'find', // a lucky find: +50
  'roads', // repair the roads: pay 100 to the well
  'oasis', // travel to the Oasis
] as const;
export type Fortune = (typeof FORTUNES)[number];

export interface Settings {
  rounds: number;
  turnMs: number;
}
export const ROUND_CHOICES = [15, 25, 40];
export const TURN_CHOICES = [20_000, 30_000, 60_000];
export const DEFAULT_SETTINGS: Settings = { rounds: 25, turnMs: 30_000 };

export function cleanSettings(input: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const s = (input && typeof input === 'object' ? input : {}) as Partial<Settings>;
  return {
    rounds: ROUND_CHOICES.includes(s.rounds as number) ? (s.rounds as number) : base.rounds,
    turnMs: TURN_CHOICES.includes(s.turnMs as number) ? (s.turnMs as number) : base.turnMs,
  };
}

export interface Player {
  id: string;
  name: string;
  bot: boolean;
  cash: number;
  pos: number;
  out: boolean;
  /** Turns to miss (a sandstorm). */
  skip: number;
}

export interface Side {
  cash: number;
  stalls: number[];
}
export interface Offer {
  from: string;
  to: string;
  give: Side;
  get: Side;
}

export type LogEntry = { n: number } & (
  | { k: 'roll'; id: string; dice: [number, number] }
  | { k: 'lap'; id: string }
  | { k: 'buy'; id: string; space: number; price: number }
  | { k: 'rent'; id: string; to: string; space: number; amount: number }
  | { k: 'build'; id: string; space: number; level: number }
  | { k: 'fortune'; id: string; card: Fortune }
  | { k: 'customs'; id: string }
  | { k: 'well'; id: string; amount: number }
  | { k: 'sold'; id: string; amount: number }
  | { k: 'broke'; id: string }
  | { k: 'skip'; id: string }
  | { k: 'offer'; id: string; to: string }
  | { k: 'traded'; id: string; to: string }
  | { k: 'declined'; id: string }
  | { k: 'round'; round: number }
  | { k: 'win'; id: string; worth: number }
);
type Entry = LogEntry extends infer E ? (E extends LogEntry ? Omit<E, 'n'> : never) : never;

export interface State {
  settings: Settings;
  players: Player[];
  owner: (string | null)[];
  level: number[];
  /** Fees and fines wait at the Oasis for whoever stops there. */
  well: number;
  turn: number;
  round: number;
  phase: 'roll' | 'buy' | 'end' | 'over';
  dice: [number, number] | null;
  card: Fortune | null;
  trade: Offer | null;
  deck: Fortune[];
  endsAt: number;
  botAt: number;
  winner: string | null;
  log: LogEntry[];
  nextN: number;
  version: number;
}

export class GameError extends Error {}
type Rng = () => number;

function shuffle<T>(a: T[], rng: Rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function say(s: State, e: Entry) {
  s.log.push({ ...e, n: s.nextN++ } as LogEntry);
  if (s.log.length > 80) s.log.splice(0, s.log.length - 80);
}

const stall = (i: number) => {
  const sp = BOARD[i];
  return sp.kind === 'stall' ? sp : null;
};

export function ownsGuild(s: State, id: string, guild: Guild) {
  return stallsOf(guild).every((i) => s.owner[i] === id);
}

export function rentOf(s: State, i: number) {
  const sp = stall(i);
  const owner = s.owner[i];
  if (!sp || !owner) return 0;
  const lvl = s.level[i];
  if (lvl === 0) return sp.rent * (ownsGuild(s, owner, sp.guild) ? 2 : 1);
  return sp.rent * LEVEL_TIMES[lvl];
}

/** What a merchant is worth: cash, stalls at their price and buildings at their cost. */
export function worth(s: State, id: string) {
  const p = s.players.find((x) => x.id === id)!;
  let w = p.cash;
  for (let i = 0; i < BOARD_SIZE; i++) {
    const sp = stall(i);
    if (sp && s.owner[i] === id) w += sp.price + s.level[i] * sp.build;
  }
  return w;
}

export function createGame(
  seats: { id: string; name: string; bot?: boolean }[],
  settings: Settings = DEFAULT_SETTINGS,
  now = Date.now(),
  rng: Rng = Math.random,
): State {
  if (seats.length < MIN_PLAYERS || seats.length > MAX_PLAYERS) throw new GameError(`Bazaar needs ${MIN_PLAYERS}–${MAX_PLAYERS} players`);
  const order = shuffle(seats.map((x) => x), rng);
  const s: State = {
    settings: cleanSettings(settings),
    players: order.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, cash: START_CASH, pos: 0, out: false, skip: 0 })),
    owner: BOARD.map(() => null),
    level: BOARD.map(() => 0),
    well: 0,
    turn: 0,
    round: 1,
    phase: 'roll',
    dice: null,
    card: null,
    trade: null,
    deck: shuffle([...FORTUNES], rng),
    endsAt: now + cleanSettings(settings).turnMs,
    botAt: now + BOT_MS,
    winner: null,
    log: [],
    nextN: 0,
    version: 0,
  };
  say(s, { k: 'round', round: 1 });
  return s;
}

function step(s: State, now: number) {
  s.endsAt = now + s.settings.turnMs;
  s.botAt = now + BOT_MS;
}

const active = (s: State) => s.players.filter((p) => !p.out);

/** Pay what is owed, selling buildings then stalls back to the market at half price if need be.
 *  to: a player's index, 'well' or 'bank'. Returns false if the payer went broke. */
function pay(s: State, payer: Player, amount: number, to: number | 'well' | 'bank'): boolean {
  if (payer.cash < amount) raise(s, payer, amount);
  const paid = Math.min(amount, payer.cash);
  payer.cash -= paid;
  if (to === 'well') s.well += paid;
  else if (to !== 'bank') s.players[to].cash += paid;
  if (paid < amount) {
    goBroke(s, payer);
    return false;
  }
  return true;
}

function raise(s: State, p: Player, need: number) {
  let got = 0;
  const mine = () => BOARD.flatMap((_, i) => (s.owner[i] === p.id ? [i] : []));
  // Buildings first, the costliest first; then the stalls themselves.
  while (p.cash < need) {
    const built = mine().filter((i) => s.level[i] > 0).sort((a, b) => stall(b)!.build - stall(a)!.build);
    if (built.length) {
      const i = built[0];
      s.level[i]--;
      const back = stall(i)!.build / 2;
      p.cash += back;
      got += back;
      continue;
    }
    const stalls = mine().sort((a, b) => stall(a)!.price - stall(b)!.price);
    if (!stalls.length) break;
    const i = stalls[0];
    s.owner[i] = null;
    const back = stall(i)!.price / 2;
    p.cash += back;
    got += back;
  }
  if (got) say(s, { k: 'sold', id: p.id, amount: got });
}

function goBroke(s: State, p: Player) {
  p.out = true;
  p.cash = 0;
  for (let i = 0; i < BOARD_SIZE; i++) {
    if (s.owner[i] === p.id) {
      s.owner[i] = null;
      s.level[i] = 0;
    }
  }
  say(s, { k: 'broke', id: p.id });
  if (s.trade && (s.trade.from === p.id || s.trade.to === p.id)) s.trade = null;
}

function finish(s: State) {
  const best = active(s).reduce((a, b) => (worth(s, b.id) > worth(s, a.id) ? b : a));
  s.phase = 'over';
  s.winner = best.id;
  s.trade = null;
  say(s, { k: 'win', id: best.id, worth: worth(s, best.id) });
}

function moveBy(s: State, p: Player, steps: number) {
  const to = (p.pos + steps) % BOARD_SIZE;
  if (to < p.pos) {
    p.cash += LAP_PAY;
    say(s, { k: 'lap', id: p.id });
  }
  p.pos = to;
}

/** What happens on the space a player stops on. */
function land(s: State, now: number) {
  const p = s.players[s.turn];
  const sp = BOARD[p.pos];
  s.phase = 'end';
  if (sp.kind === 'stall') {
    const owner = s.owner[p.pos];
    if (!owner) {
      if (p.cash >= sp.price) s.phase = 'buy';
    } else if (owner !== p.id) {
      const amount = rentOf(s, p.pos);
      const to = s.players.findIndex((x) => x.id === owner);
      say(s, { k: 'rent', id: p.id, to: owner, space: p.pos, amount });
      pay(s, p, amount, to);
    }
  } else if (sp.kind === 'fortune') {
    const card = s.deck.shift()!;
    s.deck.push(card);
    s.card = card;
    say(s, { k: 'fortune', id: p.id, card });
    fortune(s, p, card, now);
  } else if (sp.corner === 'oasis') {
    if (s.well) {
      say(s, { k: 'well', id: p.id, amount: s.well });
      p.cash += s.well;
      s.well = 0;
    }
  } else if (sp.corner === 'customs') {
    say(s, { k: 'customs', id: p.id });
    pay(s, p, CUSTOMS_FEE, 'well');
  }
}

function fortune(s: State, p: Player, card: Fortune, now: number) {
  switch (card) {
    case 'debt': p.cash += 100; break;
    case 'find': p.cash += 50; break;
    case 'camel': pay(s, p, 50, 'well'); break;
    case 'roads': pay(s, p, 100, 'well'); break;
    case 'bandits': {
      const built = s.level.reduce((t, l, i) => t + (s.owner[i] === p.id ? l : 0), 0);
      if (built) pay(s, p, 25 * built, 'well');
      break;
    }
    case 'festival': {
      const me = s.players.indexOf(p);
      for (const o of s.players) if (o !== p && !o.out) pay(s, o, 20, me);
      break;
    }
    case 'sandstorm': p.skip = 1; break;
    case 'caravan':
      moveBy(s, p, BOARD_SIZE - p.pos);
      land(s, now);
      break;
    case 'tailwind':
      moveBy(s, p, 3);
      land(s, now);
      break;
    case 'oasis':
      moveBy(s, p, (OASIS - p.pos + BOARD_SIZE) % BOARD_SIZE);
      land(s, now);
      break;
  }
}

function nextTurn(s: State, now: number) {
  s.trade = null;
  s.card = null;
  s.dice = null;
  if (active(s).length <= 1) return finish(s);
  for (let k = 0; k < s.players.length * 2; k++) {
    const i = (s.turn + 1) % s.players.length;
    if (i <= s.turn) {
      s.round++;
      if (s.round > s.settings.rounds) {
        s.round = s.settings.rounds;
        return finish(s);
      }
      say(s, { k: 'round', round: s.round });
    }
    s.turn = i;
    const p = s.players[i];
    if (p.out) continue;
    if (p.skip) {
      p.skip--;
      say(s, { k: 'skip', id: p.id });
      continue;
    }
    break;
  }
  s.phase = 'roll';
  step(s, now);
}

export type Move =
  | { type: 'roll' }
  | { type: 'buy' }
  | { type: 'skip' }
  | { type: 'build'; space: number }
  | { type: 'end' }
  | { type: 'offer'; offer: { to: string; give: Side; get: Side } }
  | { type: 'accept' }
  | { type: 'decline' };

/** Stalls a player may build on now. */
export function buildable(s: State, id: string) {
  const p = s.players.find((x) => x.id === id);
  if (!p || s.phase === 'over' || s.players[s.turn] !== p || s.phase === 'buy') return [];
  return BOARD.flatMap((sp, i) =>
    sp.kind === 'stall' && s.owner[i] === id && ownsGuild(s, id, sp.guild) && s.level[i] < MAX_LEVEL && p.cash >= sp.build ? [i] : [],
  );
}

function cleanSide(s: State, owner: string, side: unknown): Side {
  const x = (side && typeof side === 'object' ? side : {}) as Partial<Side>;
  const cash = Math.floor(Number(x.cash) || 0);
  const stalls = [...new Set(Array.isArray(x.stalls) ? x.stalls.map(Number) : [])];
  const p = s.players.find((q) => q.id === owner)!;
  if (cash < 0 || cash > p.cash) throw new GameError('Not enough coins for that trade');
  for (const i of stalls) {
    if (!stall(i) || s.owner[i] !== owner) throw new GameError('That stall is not theirs to trade');
    // Built-up stalls stay put: sell the buildings first.
    if (stallsOf(stall(i)!.guild).some((j) => s.level[j] > 0)) throw new GameError('Built-up guilds cannot be traded');
  }
  return { cash, stalls };
}

function applyTrade(s: State, o: Offer) {
  const a = s.players.find((p) => p.id === o.from)!;
  const b = s.players.find((p) => p.id === o.to)!;
  a.cash += o.get.cash - o.give.cash;
  b.cash += o.give.cash - o.get.cash;
  for (const i of o.give.stalls) s.owner[i] = b.id;
  for (const i of o.get.stalls) s.owner[i] = a.id;
}

export function act(state: State, playerId: string, move: Move, now = Date.now(), rng: Rng = Math.random): State {
  const s = structuredClone(state);
  if (s.phase === 'over') throw new GameError('The game is over');
  const p = s.players[s.turn];
  const mine = p.id === playerId;
  const type = move?.type;

  if (type === 'accept' || type === 'decline') {
    const o = s.trade;
    if (!o || o.to !== playerId) throw new GameError('There is no offer for you');
    s.trade = null;
    if (type === 'decline') say(s, { k: 'declined', id: playerId });
    else {
      // Check again: the cash or stalls may have changed since the offer was made.
      cleanSide(s, o.from, o.give);
      cleanSide(s, o.to, o.get);
      applyTrade(s, o);
      say(s, { k: 'traded', id: o.from, to: o.to });
    }
    s.version++;
    return s;
  }

  if (!mine) throw new GameError('It is not your turn');
  switch (type) {
    case 'roll': {
      if (s.phase !== 'roll') throw new GameError('You have already rolled');
      const dice: [number, number] = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
      s.dice = dice;
      say(s, { k: 'roll', id: p.id, dice });
      moveBy(s, p, dice[0] + dice[1]);
      land(s, now);
      if (p.out) {
        nextTurn(s, now);
        break;
      }
      step(s, now);
      break;
    }
    case 'buy': {
      const sp = stall(p.pos);
      if (s.phase !== 'buy' || !sp) throw new GameError('There is nothing to buy');
      if (p.cash < sp.price) throw new GameError('Not enough coins');
      p.cash -= sp.price;
      s.owner[p.pos] = p.id;
      say(s, { k: 'buy', id: p.id, space: p.pos, price: sp.price });
      s.phase = 'end';
      step(s, now);
      break;
    }
    case 'skip':
      if (s.phase !== 'buy') throw new GameError('There is nothing to buy');
      s.phase = 'end';
      step(s, now);
      break;
    case 'build': {
      const i = Number((move as { space: number }).space);
      if (!buildable(s, p.id).includes(i)) throw new GameError('You cannot build there');
      const sp = stall(i)!;
      p.cash -= sp.build;
      s.level[i]++;
      say(s, { k: 'build', id: p.id, space: i, level: s.level[i] });
      break;
    }
    case 'end':
      if (s.phase !== 'end') throw new GameError(s.phase === 'roll' ? 'Roll the dice first' : 'Buy the stall or pass it up');
      nextTurn(s, now);
      break;
    case 'offer': {
      if (s.trade) throw new GameError('Wait for the answer to your offer');
      const m = (move as { offer?: { to?: string; give?: unknown; get?: unknown } }).offer ?? {};
      const to = s.players.find((x) => x.id === m.to && !x.out && x.id !== p.id);
      if (!to) throw new GameError('Choose who to trade with');
      const give = cleanSide(s, p.id, m.give);
      const get = cleanSide(s, to.id, m.get);
      if (!give.cash && !give.stalls.length && !get.cash && !get.stalls.length) throw new GameError('The offer is empty');
      s.trade = { from: p.id, to: to.id, give, get };
      say(s, { k: 'offer', id: p.id, to: to.id });
      break;
    }
    default:
      throw new GameError('Unknown move');
  }
  s.version++;
  return s;
}

// ------------------------------------------------------------------ bots and the clock

/** A stall that completes (or would break up) the bot's guild is worth much more to it. */
function stallValue(s: State, id: string, i: number) {
  const sp = stall(i)!;
  const pair = stallsOf(sp.guild).filter((j) => j !== i).every((j) => s.owner[j] === id);
  return sp.price * (pair ? 1.8 : 1);
}

/** A bot (or an absent player's stand-in) answering an offer. */
export function botAccepts(s: State): boolean {
  const o = s.trade!;
  const gain = o.give.cash + o.give.stalls.reduce((t, i) => t + stallValue(s, o.to, i), 0);
  const loss = o.get.cash + o.get.stalls.reduce((t, i) => t + stallValue(s, o.to, i), 0);
  const me = s.players.find((p) => p.id === o.to)!;
  return gain > loss * 1.1 && me.cash - o.get.cash >= 100;
}

/** A sensible move for the player whose turn it is. */
export function botMove(s: State): Move {
  const p = s.players[s.turn];
  const reserve = 250;
  const canBuild = buildable(s, p.id).filter((i) => p.cash - stall(i)!.build >= reserve);
  if (s.phase !== 'buy' && canBuild.length) {
    // Even out: build where the level is lowest.
    const i = canBuild.reduce((a, b) => (s.level[b] < s.level[a] ? b : a));
    return { type: 'build', space: i };
  }
  if (s.phase === 'roll') return { type: 'roll' };
  if (s.phase === 'buy') {
    const sp = stall(p.pos)!;
    const completes = stallsOf(sp.guild).every((j) => j === p.pos || s.owner[j] === p.id);
    return p.cash - sp.price >= (completes ? 0 : 150) ? { type: 'buy' } : { type: 'skip' };
  }
  return { type: 'end' };
}

/** What the slow player is moved on to when their time runs out: no buying, no building. */
function timeoutMove(s: State): Move {
  if (s.phase === 'roll') return { type: 'roll' };
  if (s.phase === 'buy') return { type: 'skip' };
  return { type: 'end' };
}

/** Moves the clock on: bots answer offers and take their turns; slow players are moved on. */
export function advance(s: State, now = Date.now(), rng: Rng = Math.random): State | null {
  if (s.phase === 'over') return null;
  if (s.trade) {
    const to = s.players.find((p) => p.id === s.trade!.to)!;
    if (to.bot && now >= s.botAt) return act(s, to.id, { type: botAccepts(s) ? 'accept' : 'decline' }, now, rng);
    // An offer does not stop the clock: it lapses with the turn.
  }
  const p = s.players[s.turn];
  if (p.bot && !s.trade && now >= s.botAt) {
    const n = act(s, p.id, botMove(s), now, rng);
    n.botAt = now + BOT_MS;
    return n;
  }
  if (now >= s.endsAt) {
    const n = act(s, p.id, timeoutMove(s), now, rng);
    n.trade = null;
    return n;
  }
  return null;
}

export type View = Omit<State, 'deck'> & { me: string | null; buildable: number[] };

export function viewFor(s: State, viewer: string | null): View {
  const { deck: _deck, ...rest } = s;
  return { ...rest, log: s.log.slice(-40), me: s.players.some((p) => p.id === viewer) ? viewer : null, buildable: viewer ? buildable(s, viewer) : [] };
}
