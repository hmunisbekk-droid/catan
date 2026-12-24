import cast from './characters.json';

export { cast };
export const kinds = [
  'shot',
  'miss',
  'tonic',
  'barrel',
  'scope',
  'mustang',
  'dynamite',
  'rifle',
  'volcanic',
] as const;
export type Kind = (typeof kinds)[number];
export type Role = 'sheriff' | 'deputy' | 'outlaw' | 'drifter';
export type Winner = 'law' | 'outlaw' | 'drifter';
export type Card = { id: number; kind: Kind; suit: string; rank: number };
export interface Seat {
  id: string;
  name: string;
  bot: boolean;
  hero: string;
}
type Player = Seat & { role: Role; hp: number; max: number; hand: Card[]; gear: Card[] };
type Phase = 'draw' | 'keep' | 'play' | 'defend' | 'check' | 'ended';
type Verb =
  | 'draw'
  | 'rob'
  | 'salvage'
  | 'return'
  | 'shoot'
  | 'dodge'
  | 'hit'
  | 'equip'
  | 'drink'
  | 'heal'
  | 'discard'
  | 'finish'
  | 'choose';
export interface Move {
  verb: Verb;
  card?: number;
  other?: number;
  target?: string;
}
type Event = {
  who: string;
  what: Verb | 'turn' | 'out' | 'reveal' | 'blast' | 'safe' | 'block' | 'sunset' | 'wound';
  card?: Card;
  target?: string;
};
export interface Match {
  players: Player[];
  deck: Card[];
  pile: Card[];
  active: number;
  turn: number;
  phase: Phase;
  pending: Card[];
  shots: number;
  victim: number;
  needed: number;
  barrels: number;
  check: 'dynamite' | 'barrel';
  winner: Winner | null;
  events: Event[];
}
type Random = () => number;
export const hero = (id: string) => cast.find((h) => h.id === id)!;
function shuffle<T>(items: T[], rng: Random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
export function start(seats: Seat[], rng: Random): Match {
  if (seats.length < 4 || seats.length > 7 || new Set(seats.map((p) => p.hero)).size !== seats.length)
    throw Error('Seats');
  const roles = shuffle<Role>(
    (['sheriff', 'outlaw', 'outlaw', 'drifter', 'deputy', 'outlaw', 'deputy'] as Role[]).slice(0, seats.length),
    rng,
  );
  const players: Player[] = seats.map((p, i) => {
    const max = hero(p.hero).baseLife + Number(roles[i] === 'sheriff');
    return { ...p, role: roles[i], hp: max, max, hand: [], gear: [] };
  });
  const suits = shuffle(
    Array.from({ length: 80 }, (_, i) => ({ suit: '♠♥♦♣'[i % 4], rank: 1 + (Math.floor(i / 4) % 13) })),
    rng,
  );
  const cards = kinds.flatMap((kind, i) => Array<Kind>([31, 16, 9, 4, 4, 4, 3, 5, 4][i]).fill(kind));
  const deck = shuffle(
    cards.map((kind, id) => ({ kind, id, ...suits[id] })),
    rng,
  );
  const s: Match = {
    players,
    deck,
    pile: [],
    active: roles.indexOf('sheriff'),
    turn: 1,
    phase: 'draw',
    pending: [],
    shots: 0,
    victim: -1,
    needed: 0,
    barrels: 0,
    check: 'barrel',
    winner: null,
    events: [],
  };
  for (const p of players) draw(s, p, p.hp, rng);
  log(s, players[s.active], 'turn');
  return s;
}
function log(s: Match, p: Player, what: Event['what'], card?: Card, target?: string) {
  s.events.push({ who: p.name, what, card, target });
  if (s.events.length > 32) s.events.shift();
}
const has = (p: Player, k: Kind) => p.gear.some((c) => c.kind === k);
const alive = (s: Match) => s.players.filter((p) => p.hp > 0);
function take(s: Match, rng: Random) {
  if (!s.deck.length) s.deck = shuffle(s.pile.splice(0), rng);
  return s.deck.pop()!;
}
function draw(s: Match, p: Player, n: number, rng: Random) {
  for (let i = 0; i < n; i++) p.hand.push(take(s, rng));
}
function refill(s: Match, p: Player, rng: Random) {
  if (p.hp > 0 && !p.hand.length && p.hero === 'suzy-lafayette') draw(s, p, 1, rng);
}
function steal(s: Match, from: Player, to: Player, rng: Random) {
  if (from.hand.length) to.hand.push(from.hand.splice(Math.floor(rng() * from.hand.length), 1)[0]);
  refill(s, from, rng);
}
export function distance(s: Match, p: Player, q: Player) {
  const circle = alive(s);
  const d = Math.abs(circle.indexOf(p) - circle.indexOf(q));
  return Math.max(
    1,
    Math.min(d, circle.length - d) +
      Number(q.hero === 'paul-regret') +
      Number(has(q, 'mustang')) -
      Number(p.hero === 'rose-doolan') -
      Number(has(p, 'scope')),
  );
}
export const actor = (s: Match) =>
  s.players[s.phase === 'defend' || (s.phase === 'check' && s.check === 'barrel') ? s.victim : s.active];
const red = (c: Card) => c.suit === '♥' || c.suit === '♦';
const explodes = (c: Card) => c.suit === '♠' && c.rank >= 2 && c.rank <= 9;
const weapon = (k: Kind) => k === 'volcanic' || k === 'rifle';

// Both human clients and bots select from this server-generated list.
export function moves(s: Match, id: string): Move[] {
  const p = s.players.find((p) => p.id === id);
  if (!p?.hp || s.winner) return [];
  const out: Move[] = [];
  if (p.hero === 'sid-ketchum' && p.hp < p.max)
    p.hand.forEach((a, i) =>
      p.hand.slice(i + 1).forEach((b) => out.push({ verb: 'heal', card: a.id, other: b.id })),
    );
  if (actor(s) !== p) return out;
  if (s.phase === 'check' || s.phase === 'keep') {
    for (const c of s.pending) out.push({ verb: s.phase === 'keep' ? 'return' : 'choose', card: c.id });
  } else if (s.phase === 'draw') {
    out.push({ verb: 'draw' });
    if (p.hero === 'jesse-jones')
      for (const q of alive(s)) if (q !== p && q.hand.length) out.push({ verb: 'rob', target: q.id });
    if (p.hero === 'pedro-ramirez' && s.pile.length) out.push({ verb: 'salvage' });
  } else if (s.phase === 'defend') {
    for (const c of p.hand)
      if (c.kind === 'miss' || (p.hero === 'calamity-janet' && c.kind === 'shot'))
        out.push({ verb: 'dodge', card: c.id });
    out.push({ verb: 'hit' });
  } else if (s.phase === 'play') {
    const free = !s.shots || p.hero === 'willy-the-kid' || has(p, 'volcanic');
    for (const { id: card, kind } of p.hand) {
      if (kind === 'shot' || (kind === 'miss' && p.hero === 'calamity-janet')) {
        if (free)
          for (const q of alive(s))
            if (q !== p && distance(s, p, q) <= (has(p, 'rifle') ? 3 : 1))
              out.push({ verb: 'shoot', card, target: q.id });
      } else if (kind === 'tonic') {
        if (p.hp < p.max) out.push({ verb: 'drink', card });
      } else if (kind !== 'miss' && !has(p, kind)) out.push({ verb: 'equip', card });
      if (p.hand.length > p.hp) out.push({ verb: 'discard', card });
    }
    if (p.hand.length <= p.hp) out.push({ verb: 'finish' });
  }
  return out;
}

function damage(s: Match, p: Player, n: number, rng: Random, source?: Player) {
  for (let i = 0; i < n && p.hp; i++) {
    p.hp--;
    log(s, p, 'wound');
    if (p.hero === 'bart-cassidy') draw(s, p, 1, rng);
    if (p.hero === 'el-gringo' && source) steal(s, source, p, rng);
    if (!p.hp) {
      const tonic = p.hand.findIndex((c) => c.kind === 'tonic');
      if (tonic >= 0) {
        s.pile.push(p.hand.splice(tonic, 1)[0]);
        p.hp = 1;
        log(s, p, 'drink');
      } else if (p.hero === 'sid-ketchum' && p.hand.length >= 2) {
        s.pile.push(...p.hand.splice(0, 2));
        p.hp = 1;
        log(s, p, 'heal');
      }
    }
    refill(s, p, rng);
  }
  if (p.hp) return;
  log(s, p, 'out');
  const sam = alive(s).find((q) => q.hero === 'vulture-sam');
  (sam?.hand ?? s.pile).push(...p.hand.splice(0), ...p.gear.splice(0));
  const left = alive(s);
  if (p.role === 'sheriff') s.winner = left.length === 1 && left[0].role === 'drifter' ? 'drifter' : 'outlaw';
  else if (!left.some((q) => q.role === 'outlaw' || q.role === 'drifter')) s.winner = 'law';
  if (s.winner) s.phase = 'ended';
}
function next(s: Match) {
  let i = s.active;
  do i = (i + 1) % s.players.length;
  while (!s.players[i].hp);
  return i;
}
function begin(s: Match, rng: Random) {
  s.active = next(s);
  const p = s.players[s.active];
  s.shots = 0;
  s.turn++;
  log(s, p, 'turn');
  // Rising heat ends stand-offs between riders who can't reach each other.
  if (s.turn > 8 * s.players.length) {
    log(s, p, 'sunset');
    damage(s, p, 1 + Math.floor((s.turn - 1) / s.players.length / 12), rng);
    if (s.winner) return;
    if (!p.hp) return begin(s, rng);
  }
  s.phase = 'draw';
  if (has(p, 'dynamite')) check(s, p, 'dynamite', rng);
}
function check(s: Match, p: Player, kind: Match['check'], rng: Random) {
  s.check = kind;
  s.pending = [take(s, rng)];
  if (p.hero === 'lucky-duke') {
    s.pending.push(take(s, rng));
    s.phase = 'check';
  } else resolve(s, p, s.pending[0], rng);
}
function defend(s: Match, rng: Random) {
  if (!s.needed) s.phase = 'play';
  else if (s.barrels) {
    s.barrels--;
    check(s, s.players[s.victim], 'barrel', rng);
  } else s.phase = 'defend';
}
function resolve(s: Match, p: Player, c: Card, rng: Random) {
  s.pile.push(...s.pending.splice(0));
  log(s, p, 'reveal', c);
  if (s.check === 'barrel') {
    if (c.suit === '♥') {
      s.needed--;
      log(s, p, 'block');
    }
    defend(s, rng);
  } else {
    const bomb = p.gear.splice(
      p.gear.findIndex((x) => x.kind === 'dynamite'),
      1,
    )[0];
    s.phase = 'draw';
    if (explodes(c)) {
      s.pile.push(bomb);
      log(s, p, 'blast');
      damage(s, p, 3, rng);
      if (!s.winner && !p.hp) begin(s, rng);
    } else {
      const q = s.players[next(s)];
      (has(q, 'dynamite') ? s.pile : q.gear).push(bomb);
      log(s, p, 'safe');
    }
  }
}
function opening(s: Match, p: Player, m: Move, rng: Random) {
  if (p.hero === 'kit-carlson') {
    s.pending = [take(s, rng), take(s, rng), take(s, rng)];
    s.phase = 'keep';
    return;
  }
  if (m.verb === 'rob') steal(s, s.players.find((q) => q.id === m.target)!, p, rng);
  else if (m.verb === 'salvage') p.hand.push(s.pile.pop()!);
  else draw(s, p, 1, rng);
  const second = take(s, rng);
  p.hand.push(second);
  if (p.hero === 'black-jack') {
    log(s, p, 'reveal', second);
    if (red(second)) draw(s, p, 1, rng);
  }
  s.phase = 'play';
}

export function advance(state: Match, id: string, index: number, rng: Random): Match {
  const m = moves(state, id)[index];
  if (!Number.isInteger(index) || !m) throw Error('Illegal move');
  const s = structuredClone(state);
  const p = s.players.find((q) => q.id === id)!;
  const q = s.players.find((q) => q.id === m.target);
  const card = p.hand.find((c) => c.id === m.card);
  const use = () =>
    p.hand.splice(
      p.hand.findIndex((c) => c.id === m.card),
      1,
    )[0];
  if (m.verb !== 'choose' && m.verb !== 'return') log(s, p, m.verb, m.verb === 'heal' ? undefined : card, q?.name);
  switch (m.verb) {
    case 'draw':
    case 'rob':
    case 'salvage':
      opening(s, p, m, rng);
      break;
    case 'return':
      s.deck.push(
        s.pending.splice(
          s.pending.findIndex((c) => c.id === m.card),
          1,
        )[0],
      );
      p.hand.push(...s.pending.splice(0));
      s.phase = 'play';
      break;
    case 'choose':
      resolve(s, p, s.pending.find((c) => c.id === m.card)!, rng);
      break;
    case 'shoot':
      s.pile.push(use());
      s.shots++;
      s.victim = s.players.indexOf(q!);
      s.needed = p.hero === 'slab-the-killer' ? 2 : 1;
      s.barrels = Number(has(q!, 'barrel')) + Number(q!.hero === 'jourdonnais');
      defend(s, rng);
      break;
    case 'dodge':
      s.pile.push(use());
      s.needed--;
      defend(s, rng);
      break;
    case 'hit':
      s.phase = 'play';
      damage(s, p, 1, rng, s.players[s.active]);
      break;
    case 'equip': {
      const old = p.gear.findIndex((c) => weapon(c.kind));
      if (weapon(card!.kind) && old >= 0) s.pile.push(p.gear.splice(old, 1)[0]);
      p.gear.push(use());
      break;
    }
    case 'drink':
      p.hp++;
      s.pile.push(use());
      break;
    case 'heal':
      s.pile.push(
        use(),
        p.hand.splice(
          p.hand.findIndex((c) => c.id === m.other),
          1,
        )[0],
      );
      p.hp++;
      break;
    case 'discard':
      s.pile.push(use());
      break;
    case 'finish':
      begin(s, rng);
      break;
  }
  refill(s, p, rng);
  return s;
}

export function view(s: Match, id: string) {
  const me = s.players.find((p) => p.id === id)!;
  return {
    phase: s.phase,
    turn: s.turn,
    actor: actor(s).id,
    needed: s.needed,
    check: s.check,
    winner: s.winner,
    moves: moves(s, id),
    hand: me.hand,
    pending: actor(s) === me ? s.pending : [],
    top: s.pile.at(-1),
    events: s.events,
    players: s.players.map(({ hand, role, ...p }) => ({
      ...p,
      count: hand.length,
      role: p.id === id || !p.hp || s.winner || role === 'sheriff' ? role : null,
      distance: me.hp && p.hp && me.id !== p.id ? distance(s, me, s.players.find((q) => q.id === p.id)!) : 0,
    })),
  };
}
export type View = ReturnType<typeof view>;
export type Table = {
  code: string;
  me: string;
  host: string;
  seats: Seat[];
  revision: number;
  game: View | null;
  online: string[];
};

export function bot(s: Match, rng: Random) {
  const p = actor(s);
  const choices = moves(s, p.id);
  const score = (m: Move) => {
    const c = p.hand.find((x) => x.id === m.card) ?? s.pending.find((x) => x.id === m.card);
    switch (m.verb) {
      case 'choose':
        return Number(s.check === 'barrel' ? c?.suit === '♥' : !explodes(c!));
      case 'return':
        return c?.kind === 'dynamite' || has(p, c!.kind) ? 2 : 0;
      case 'dodge':
      case 'drink':
      case 'rob':
        return 50;
      case 'heal':
        return p.hp === 1 ? 42 : -2;
      case 'equip':
        return c?.kind === 'dynamite' ? 1 : weapon(c!.kind) && p.gear.some((x) => weapon(x.kind)) ? -1 : 40;
      case 'shoot': {
        const target = s.players.find((q) => q.id === m.target)!;
        const sheriff = target.role === 'sheriff';
        if (sheriff && p.role === 'deputy') return -20;
        if (sheriff && p.role === 'drifter' && alive(s).length > 2) return -20;
        const hostile = s.events.some((e) => e.who === target.name && e.what === 'shoot' && e.target === p.name);
        return (sheriff ? 35 : hostile ? 29 : 20) - target.hp;
      }
      case 'discard':
        return c?.kind === 'dynamite' || has(p, c!.kind) ? -4 : -8;
      default:
        return 0;
    }
  };
  const scored = choices.map((m) => score(m) + rng() * 0.5);
  return scored.indexOf(Math.max(...scored));
}
