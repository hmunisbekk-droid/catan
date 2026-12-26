// 101 (Сто одно): a folk shedding card game on a 36-card deck.
//
// Match the top card by suit or rank. A queen is played on anything and names the suit.
// A six must be covered by the same player, a seven makes the next player draw 2 and miss
// the turn, the king of spades makes them draw 4 and miss it, an ace skips them.
// When someone empties their hand, everyone else adds up the points left in theirs.
// Over 101 points you are out; exactly 101 drops you back to 0. The last one in wins.
//
// Pure functions over plain data: the server keeps the State and sends each player a View.

export const SUITS = ['S', 'C', 'D', 'H'] as const;
export const RANKS = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;
export type Suit = (typeof SUITS)[number];
export type Rank = (typeof RANKS)[number];
/** A card is its rank then its suit: '10H', 'QS', '6C'. */
export type Card = string;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const LIMIT = 101;
/** Pause between rounds so everyone can see the scores. */
export const ROUND_PAUSE_MS = 6000;
export const BOT_MS = Number(globalThis.process?.env?.BOT_DELAY_MS ?? 900);

export const rankOf = (c: Card) => c.slice(0, -1) as Rank;
export const suitOf = (c: Card) => c.slice(-1) as Suit;

export const POINTS: Record<Rank, number> = { '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 2, Q: 3, K: 4, A: 11 };
export const cardPoints = (c: Card) => (c === 'KS' ? 40 : POINTS[rankOf(c)]);
/** Going out on a queen takes points off: 20, or 40 for the queen of spades. */
export const queenBonus = (c: Card) => (rankOf(c) !== 'Q' ? 0 : c === 'QS' ? 40 : 20);

export interface Settings {
  handSize: 4 | 5;
  turnMs: number;
}
export const DEFAULT_SETTINGS: Settings = { handSize: 5, turnMs: 30_000 };
export const TURN_CHOICES = [20_000, 30_000, 60_000];

export function cleanSettings(input: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const s = (input && typeof input === 'object' ? input : {}) as Partial<Settings>;
  return {
    handSize: s.handSize === 4 || s.handSize === 5 ? s.handSize : base.handSize,
    turnMs: TURN_CHOICES.includes(s.turnMs as number) ? (s.turnMs as number) : base.turnMs,
  };
}

export interface Player {
  id: string;
  name: string;
  bot: boolean;
  hand: Card[];
  score: number;
  out: boolean;
}

export type LogEntry = { n: number } & (
  | { k: 'round'; round: number }
  | { k: 'play'; id: string; card: Card; suit?: Suit }
  | { k: 'draw'; id: string; count: number }
  | { k: 'pass'; id: string }
  | { k: 'skip'; id: string; draw: number }
  | { k: 'reshuffle' }
  | { k: 'won'; id: string; bonus: number }
  | { k: 'reset'; id: string }
  | { k: 'out'; id: string; score: number }
  | { k: 'win'; id: string | null }
);
type Entry = LogEntry extends infer E ? (E extends LogEntry ? Omit<E, 'n'> : never) : never;

export interface RoundResult {
  winner: string;
  /** Points each player added this round (negative for the winner's queen bonus). */
  added: Record<string, number>;
}

export interface State {
  settings: Settings;
  players: Player[];
  deck: Card[];
  pile: Card[];
  /** The suit to follow: the top card's, or the one a queen named. */
  suit: Suit;
  turn: number;
  dealer: number;
  round: number;
  /** The current player put down a six and must cover it. */
  cover: boolean;
  /** The current player has drawn this turn and may now pass. */
  drew: boolean;
  phase: 'play' | 'pause' | 'over';
  /** When the current player's time runs out (or the pause ends). */
  endsAt: number;
  /** When a bot moves. */
  botAt: number;
  last: RoundResult | null;
  winner: string | null;
  log: LogEntry[];
  nextN: number;
  version: number;
}

export class GameError extends Error {}

type Rng = () => number;

export function newDeck(): Card[] {
  return SUITS.flatMap((s) => RANKS.map((r) => r + s));
}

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

const top = (s: State) => s.pile[s.pile.length - 1];

export function playable(s: State, card: Card): boolean {
  if (rankOf(card) === 'Q') return true;
  return suitOf(card) === s.suit || rankOf(card) === rankOf(top(s));
}

/** Who plays after the player at index i (skipping those who are out). */
function nextActive(s: State, i: number) {
  for (let k = 1; k <= s.players.length; k++) {
    const j = (i + k) % s.players.length;
    if (!s.players[j].out) return j;
  }
  return i;
}

function startTurn(s: State, i: number, now: number) {
  s.turn = i;
  s.cover = false;
  s.drew = false;
  s.endsAt = now + s.settings.turnMs;
  s.botAt = now + BOT_MS;
}

/** Take n cards from the deck, reshuffling the pile under its top card when it runs out. */
function draw(s: State, p: Player, n: number, rng: Rng) {
  let got = 0;
  for (; got < n; got++) {
    if (!s.deck.length) {
      if (s.pile.length <= 1) break;
      const keep = s.pile.pop()!;
      s.deck = shuffle(s.pile, rng);
      s.pile = [keep];
      say(s, { k: 'reshuffle' });
    }
    p.hand.push(s.deck.pop()!);
  }
  return got;
}

function deal(s: State, now: number, rng: Rng) {
  s.round++;
  s.deck = shuffle(newDeck(), rng);
  s.pile = [];
  for (const p of s.players) p.hand = [];
  for (const p of s.players) if (!p.out) draw(s, p, s.settings.handSize, rng);
  s.pile.push(s.deck.pop()!);
  s.suit = suitOf(top(s));
  s.phase = 'play';
  s.last = s.round === 1 ? null : s.last;
  say(s, { k: 'round', round: s.round });
  startTurn(s, nextActive(s, s.dealer), now);
}

export function createGame(
  seats: { id: string; name: string; bot?: boolean }[],
  settings: Settings = DEFAULT_SETTINGS,
  now = Date.now(),
  rng: Rng = Math.random,
): State {
  if (seats.length < MIN_PLAYERS || seats.length > MAX_PLAYERS) throw new GameError(`101 needs ${MIN_PLAYERS}–${MAX_PLAYERS} players`);
  const s: State = {
    settings: cleanSettings(settings),
    players: seats.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, hand: [], score: 0, out: false })),
    deck: [],
    pile: [],
    suit: 'S',
    turn: 0,
    dealer: Math.floor(rng() * seats.length),
    round: 0,
    cover: false,
    drew: false,
    phase: 'play',
    endsAt: 0,
    botAt: 0,
    last: null,
    winner: null,
    log: [],
    nextN: 0,
    version: 0,
  };
  deal(s, now, rng);
  return s;
}

export type Move = { type: 'play'; card: Card; suit?: Suit } | { type: 'draw' } | { type: 'pass' };

/** What the current player may do. */
export function options(s: State) {
  const p = s.players[s.turn];
  const canDrawMore = s.deck.length > 0 || s.pile.length > 1;
  return {
    cards: s.phase === 'play' ? p.hand.filter((c) => playable(s, c)) : [],
    // Once per turn, or as often as it takes to cover a six.
    draw: s.phase === 'play' && canDrawMore && (!s.drew || s.cover),
    // After drawing; and if there is nothing left to draw, a six can't be covered either.
    pass: s.phase === 'play' && (s.cover ? !canDrawMore && !p.hand.some((c) => playable(s, c)) : s.drew || !canDrawMore),
  };
}

function endRound(s: State, winner: Player, last: Card, now: number) {
  const added: Record<string, number> = {};
  for (const p of s.players) {
    if (p.out) continue;
    const pts = p === winner ? -queenBonus(last) : p.hand.reduce((t, c) => t + cardPoints(c), 0);
    added[p.id] = pts;
    p.score = Math.max(0, p.score + pts);
  }
  say(s, { k: 'won', id: winner.id, bonus: queenBonus(last) });
  const outNow: Player[] = [];
  for (const p of s.players) {
    if (p.out) continue;
    if (p.score === LIMIT) {
      p.score = 0;
      say(s, { k: 'reset', id: p.id });
    } else if (p.score > LIMIT) {
      p.out = true;
      outNow.push(p);
      say(s, { k: 'out', id: p.id, score: p.score });
    }
  }
  s.last = { winner: winner.id, added };
  const left = s.players.filter((p) => !p.out);
  if (left.length <= 1) {
    // Everyone left went over together: the lowest score of them wins.
    const champ = left[0] ?? outNow.reduce((a, b) => (b.score < a.score ? b : a));
    s.winner = champ.id;
    s.phase = 'over';
    say(s, { k: 'win', id: champ.id });
    return;
  }
  s.phase = 'pause';
  s.endsAt = now + ROUND_PAUSE_MS;
  s.dealer = nextActive(s, s.dealer);
}

export function act(state: State, playerId: string, move: Move, now = Date.now(), rng: Rng = Math.random): State {
  const s = structuredClone(state);
  if (s.phase !== 'play') throw new GameError('Wait for the next round');
  const p = s.players[s.turn];
  if (p.id !== playerId) throw new GameError('It is not your turn');
  const can = options(s);

  if (move?.type === 'draw') {
    if (!can.draw) throw new GameError('You cannot draw now');
    draw(s, p, 1, rng);
    s.drew = true;
    say(s, { k: 'draw', id: p.id, count: 1 });
  } else if (move?.type === 'pass') {
    if (!can.pass) throw new GameError(s.cover ? 'Cover the six first' : 'Draw a card first');
    say(s, { k: 'pass', id: p.id });
    startTurn(s, nextActive(s, s.turn), now);
  } else if (move?.type === 'play') {
    const card = String(move.card);
    if (!p.hand.includes(card)) throw new GameError('You do not have that card');
    if (!playable(s, card)) throw new GameError('That card does not fit');
    const rank = rankOf(card);
    if (rank === 'Q' && !SUITS.includes(move.suit as Suit)) throw new GameError('Name a suit');
    p.hand.splice(p.hand.indexOf(card), 1);
    s.pile.push(card);
    s.suit = rank === 'Q' ? (move.suit as Suit) : suitOf(card);
    say(s, rank === 'Q' ? { k: 'play', id: p.id, card, suit: s.suit } : { k: 'play', id: p.id, card });
    if (rank === '6') {
      // The same player goes again, drawing until they can cover it.
      s.cover = true;
      s.drew = false;
      s.endsAt = now + s.settings.turnMs;
      s.botAt = now + BOT_MS;
    } else if (!p.hand.length) {
      endRound(s, p, card, now);
    } else {
      let next = nextActive(s, s.turn);
      const penalty = card === 'KS' ? 4 : rank === '7' ? 2 : 0;
      if (penalty || rank === 'A') {
        const victim = s.players[next];
        const got = penalty ? draw(s, victim, penalty, rng) : 0;
        say(s, { k: 'skip', id: victim.id, draw: got });
        next = nextActive(s, next);
      }
      startTurn(s, next, now);
    }
  } else throw new GameError('Unknown move');
  s.version++;
  return s;
}

/** A sensible move: the bots' and what a player who runs out of time does. */
export function botMove(s: State): Move {
  const p = s.players[s.turn];
  const can = options(s);
  if (can.cards.length) {
    const next = s.players[nextActive(s, s.turn)];
    const suitCount = (x: Suit) => p.hand.filter((c) => suitOf(c) === x && rankOf(c) !== 'Q').length;
    const best = SUITS.reduce((a, b) => (suitCount(b) > suitCount(a) ? b : a));
    const score = (c: Card) => {
      const r = rankOf(c);
      let v = cardPoints(c);
      if (r === 'Q') v = p.hand.length === 1 ? 100 : -50; // keep queens to go out on
      if ((r === '7' || c === 'KS' || r === 'A') && next.hand.length <= 2) v += 30;
      if (r === '6') v += p.hand.some((o) => o !== c && suitOf(o) === suitOf(c)) ? 5 : -20;
      return v;
    };
    const card = can.cards.reduce((a, b) => (score(b) > score(a) ? b : a));
    return rankOf(card) === 'Q' ? { type: 'play', card, suit: best } : { type: 'play', card };
  }
  if (can.draw) return { type: 'draw' };
  return { type: 'pass' };
}

/** Moves the clock on: bots play, slow players get the sensible move, the next round is dealt. */
export function advance(s: State, now = Date.now(), rng: Rng = Math.random): State | null {
  if (s.phase === 'pause') {
    if (now < s.endsAt) return null;
    const n = structuredClone(s);
    deal(n, now, rng);
    n.version++;
    return n;
  }
  if (s.phase !== 'play') return null;
  const p = s.players[s.turn];
  if ((p.bot && now >= s.botAt) || now >= s.endsAt) {
    return act(s, p.id, botMove(s), now, rng);
  }
  return null;
}

export interface PlayerView {
  id: string;
  name: string;
  bot: boolean;
  cards: number;
  score: number;
  out: boolean;
}

export interface View {
  players: PlayerView[];
  me: string | null;
  hand: Card[];
  /** Cards from my hand I may play now (empty when it isn't my turn). */
  playable: Card[];
  canDraw: boolean;
  canPass: boolean;
  top: Card;
  suit: Suit;
  deck: number;
  turn: string;
  cover: boolean;
  phase: State['phase'];
  endsAt: number;
  round: number;
  last: RoundResult | null;
  winner: string | null;
  log: LogEntry[];
  version: number;
}

export function viewFor(s: State, viewer: string | null): View {
  const me = s.players.find((p) => p.id === viewer) ?? null;
  const mine = !!me && s.players[s.turn] === me && s.phase === 'play';
  const can = options(s);
  return {
    players: s.players.map((p) => ({ id: p.id, name: p.name, bot: p.bot, cards: p.hand.length, score: p.score, out: p.out })),
    me: me?.id ?? null,
    hand: me ? sortHand(me.hand) : [],
    playable: mine ? can.cards : [],
    canDraw: mine && can.draw,
    canPass: mine && can.pass,
    top: top(s),
    suit: s.suit,
    deck: s.deck.length,
    turn: s.players[s.turn].id,
    cover: s.cover,
    phase: s.phase,
    endsAt: s.endsAt,
    round: s.round,
    last: s.last,
    winner: s.winner,
    log: s.log.slice(-40),
    version: s.version,
  };
}

export function sortHand(hand: Card[]) {
  return [...hand].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || RANKS.indexOf(rankOf(a)) - RANKS.indexOf(rankOf(b)));
}
