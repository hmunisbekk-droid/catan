import { geometryFor } from './geometry';
import { legalCities, legalRoads, legalSettlements, legalShips, player, randInt, victoryPoints } from './rules';
import { WONDERS } from './scenarios';
import { legalMoves, type LegalMoves } from './view';
import { COSTS, PRODUCES, RESOURCES, handTotal, type Action, type GameState, type Hand, type Resource, type Rng } from './types';

/**
 * A simple computer player. It plays by the same rules as everyone else and only
 * looks at what a person in its seat could see: its own hand, the board and public
 * counts. It builds greedily (city, then settlement, then development cards and
 * roads), trades with the bank to finish a build, never offers trades, and accepts
 * an offer only when it helps and the offerer is not close to winning.
 */

const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
type Cost = Partial<Hand>;

const canPay = (h: Hand, c: Cost) => RESOURCES.every((r) => h[r] >= (c[r] ?? 0));
const missing = (h: Hand, c: Cost) => RESOURCES.reduce((n, r) => n + Math.max(0, (c[r] ?? 0) - h[r]), 0);

function best<T>(items: T[], score: (t: T) => number, rng: Rng): T | undefined {
  let top: T[] = [];
  let topScore = -Infinity;
  for (const it of items) {
    const sc = score(it);
    if (sc > topScore + 1e-9) {
      top = [it];
      topScore = sc;
    } else if (Math.abs(sc - topScore) <= 1e-9) top.push(it);
  }
  return top.length ? top[randInt(rng, top.length)] : undefined;
}

/** How much a corner produces for the bot, favouring resources it lacks. */
function cornerValue(s: GameState, pid: string, corner: string): number {
  const geo = geometryFor(s);
  const owned = new Set<Resource>();
  for (const [c, b] of Object.entries(s.buildings)) {
    if (b.owner !== pid) continue;
    for (const h of geo.corners[c]?.hexes ?? []) {
      const r = PRODUCES[geo.hexes[h].terrain];
      if (r) owned.add(r);
    }
  }
  let v = 0;
  const here = new Set<Resource>();
  for (const h of geo.corners[corner]?.hexes ?? []) {
    const hex = geo.hexes[h];
    const r = PRODUCES[hex.terrain];
    if (hex.terrain === 'gold' && hex.number) v += (PIPS[hex.number] ?? 0) * 1.2;
    if (!r || !hex.number) continue;
    const pips = PIPS[hex.number] ?? 0;
    v += s.board.robberHex === h ? pips * 0.3 : pips;
    if (!owned.has(r) && !here.has(r)) v += 1.5;
    here.add(r);
  }
  if (s.board.harbors.some((hb) => geo.edges[hb.edge]?.corners.includes(corner))) v += 1;
  return v;
}

/** Best value among the corners a road/ship edge leads to. */
function edgeValue(s: GameState, pid: string, edge: string): number {
  const geo = geometryFor(s);
  const e = geo.edges[edge];
  if (!e) return 0;
  let v = 0;
  for (const c of e.corners) {
    if (s.buildings[c]) continue;
    const blocked = geo.corners[c].corners.some((n) => s.buildings[n]);
    v = Math.max(v, (blocked ? 0.3 : 1) * cornerValue(s, pid, c));
    // Look one step further out.
    for (const n of geo.corners[c].corners) {
      if (s.buildings[n] || geo.corners[n].corners.some((m) => s.buildings[m])) continue;
      v = Math.max(v, 0.6 * cornerValue(s, pid, n));
    }
  }
  return v;
}

/** Choose `n` cards to give up, keeping what the next build needs. */
function chooseDiscard(hand: Hand, n: number, keep: Cost): Partial<Hand> {
  const h = { ...hand };
  const out: Partial<Hand> = {};
  for (let i = 0; i < n; i++) {
    const r = RESOURCES.filter((x) => h[x] > 0).sort((a, b) => h[b] - (keep[b] ?? 0) - (h[a] - (keep[a] ?? 0)))[0];
    h[r]--;
    out[r] = (out[r] ?? 0) + 1;
  }
  return out;
}

/** Choose `n` resources to take, filling what the goal lacks first. */
function chooseGain(hand: Hand, n: number, goal: Cost): Partial<Hand> {
  const h = { ...hand };
  const out: Partial<Hand> = {};
  for (let i = 0; i < n; i++) {
    const r = [...RESOURCES].sort((a, b) => h[a] - (goal[a] ?? 0) - (h[b] - (goal[b] ?? 0)))[0];
    h[r]++;
    out[r] = (out[r] ?? 0) + 1;
  }
  return out;
}

/**
 * What the bot is saving for next. Uses the rule functions directly rather than
 * legalMoves, which is empty outside the bot's own turn (discards, gold, trade replies).
 */
function goal(s: GameState, pid: string): Cost {
  const p = player(s, pid);
  const wonderLevel = ownWonder(s, pid);
  if (wonderLevel && s.mode === 'wonders') return wonderLevel;
  const options: Cost[] = [];
  const spots = p.piecesLeft.settlements ? legalSettlements(s, pid).length : 0;
  if (p.piecesLeft.cities && legalCities(s, pid).length) options.push(COSTS.city);
  if (spots) options.push(COSTS.settlement);
  // Nowhere to settle: expand toward new spots (on islands that means ships).
  else if (p.piecesLeft.roads && legalRoads(s, pid).length) options.push(COSTS.road);
  else if (p.piecesLeft.ships && legalShips(s, pid).length) options.push(COSTS.ship);
  // Save for whichever is closest; earlier options win ties.
  const closest = options.sort((x, y) => missing(p.hand, x) - missing(p.hand, y))[0];
  if (closest) return closest;
  return COSTS.devCard;
}

/** Hex to block: hurts the leader most, never the bot itself. */
function robberHex(s: GameState, pid: string, options: string[], rng: Rng): string {
  const geo = geometryFor(s);
  return (
    best(
      options,
      (h) => {
        const hex = geo.hexes[h];
        const pips = hex.number ? PIPS[hex.number] ?? 0 : 0.5;
        let v = 0;
        for (const c of geo.hexCorners[h] ?? []) {
          const b = s.buildings[c];
          if (!b) continue;
          const w = b.type === 'city' ? 2 : 1;
          if (b.owner === pid) v -= 10 * w;
          else v += w * (1 + victoryPoints(s, b.owner, false) / 3);
        }
        for (const e of geo.hexEdges[h] ?? []) {
          const ship = s.ships[e];
          if (ship && ship.owner !== pid) v += 1;
          if (ship && ship.owner === pid) v -= 3;
        }
        return v * (1 + pips / 5);
      },
      rng,
    ) ?? options[0]
  );
}

function playable(s: GameState, pid: string, card: string) {
  if (s.turn.devPlayed || !player(s, pid).devCards.some((d) => d.type === card && d.boughtOnTurn < s.turn.number)) return false;
  // In Corsair Strongholds a knight turns one of your ships into a warship.
  if (card === 'knight' && s.mode === 'corsairs') return Object.values(s.ships).some((sh) => sh.owner === pid && !sh.warship);
  return true;
}

/** The wonder the bot owns, if any, and what its next level costs. */
function ownWonder(s: GameState, pid: string) {
  const entry = (Object.entries(s.scenario.wonders) as [keyof typeof WONDERS, { owner: string | null; level: number }][]).find(([, w]) => w.owner === pid);
  return entry ? WONDERS[entry[0]].level : null;
}

/** The bot's next move, or null when it has nothing to do right now. */
export function botAction(s: GameState, pid: string, rng: Rng): Action | null {
  if (s.phase === 'ended') return null;
  const p = player(s, pid);
  const hand = p.hand;
  const mine = s.turn.active === pid;

  if (s.phase === 'discard') {
    const n = s.pendingDiscards[pid];
    return n ? { type: 'discard', cards: chooseDiscard(hand, n, goal(s, pid)) } : null;
  }
  if (s.phase === 'goldChoice') {
    const n = s.pendingGold[pid];
    return n ? { type: 'chooseGold', cards: chooseGain(hand, n, goal(s, pid)) } : null;
  }

  // Trade offers made to the bot on someone else's turn.
  const offer = s.tradeOffers.find((o) => o.to.includes(pid) && !o.responses[pid] && o.from !== pid);
  if (offer && !mine) {
    const legal = legalMoves(s, pid);
    const g = goal(s, pid);
    const after = { ...hand };
    for (const r of RESOURCES) after[r] += offer.give[r] - offer.receive[r];
    const helps = canPay(hand, offer.receive) && missing(after, g) < missing(hand, g);
    const offererClose = victoryPoints(s, offer.from, false) >= s.vpTarget - 2;
    return { type: 'respondTrade', offerId: offer.id, response: helps && !offererClose ? 'accept' : 'decline' };
  }
  if (!mine) return null;

  const legal = legalMoves(s, pid);
  switch (s.phase) {
    case 'setup': {
      if (s.setup!.step === 'settlement') return { type: 'placeSettlement', corner: best(legal.settlements, (c) => cornerValue(s, pid, c), rng)! };
      if (legal.roads.length) return { type: 'placeRoad', edge: best(legal.roads, (e) => edgeValue(s, pid, e), rng)! };
      return { type: 'placeShip', edge: best(legal.ships, (e) => edgeValue(s, pid, e), rng)! };
    }
    case 'roll': {
      if (s.turn.freeRoads) return { type: 'skipFreeRoads' };
      // Knight first if the robber sits on one of the bot's hexes.
      const geo = geometryFor(s);
      const blocked = s.board.robberHex && (geo.hexCorners[s.board.robberHex] ?? []).some((c) => s.buildings[c]?.owner === pid);
      if (blocked && playable(s, pid, 'knight')) return { type: 'playDevCard', card: 'knight' };
      return { type: 'rollDice' };
    }
    case 'moveRobber': {
      const options = [...legal.robber, ...legal.pirate];
      return { type: 'moveRobber', hex: robberHex(s, pid, options, rng) };
    }
    case 'steal': {
      const target = best(s.robber!.candidates, (id) => victoryPoints(s, id, false) * 2 + handTotal(player(s, id).hand) / 4, rng)!;
      const clothy = s.mode === 'weavers' && player(s, target).cloth > 0;
      return { type: 'steal', target, ...(clothy && handTotal(player(s, target).hand) === 0 ? { take: 'cloth' as const } : {}) };
    }
    case 'main':
      return mainMove(s, pid, legal, rng);
  }
  return null;
}

function mainMove(s: GameState, pid: string, legal: LegalMoves, rng: Rng): Action {
  const p = player(s, pid);
  const hand = p.hand;

  // Answer counter-offers to the bot's own (never made) offers, and clear its old offers.
  const own = s.tradeOffers.find((o) => o.from === pid);
  if (own) return { type: 'cancelTrade', offerId: own.id };

  if (s.turn.freeRoads) {
    if (legal.roads.length) return { type: 'placeRoad', edge: best(legal.roads, (e) => edgeValue(s, pid, e), rng)! };
    if (legal.ships.length) return { type: 'placeShip', edge: best(legal.ships, (e) => edgeValue(s, pid, e), rng)! };
    return { type: 'skipFreeRoads' };
  }

  // Scenario actions that cost nothing or win outright.
  if (legal.harborSpots.length && p.heldHarbors.length) return { type: 'placeHarbor', edge: legal.harborSpots[0] };
  // Attack with 4+ warships (wins more often than not against a die); build them with knights first.
  const warships = Object.values(s.ships).filter((sh) => sh.owner === pid && sh.warship).length;
  if (legal.canAttackFortress && warships >= 4) return { type: 'attackFortress' };
  if (legal.canAttackFortress && playable(s, pid, 'knight')) return { type: 'playDevCard', card: 'knight' };
  const wonderLevel = ownWonder(s, pid);
  if (legal.canBuildWonder && wonderLevel && canPay(hand, wonderLevel)) return { type: 'buildWonder' };
  const wonder = legal.claimableWonders.find((w) => canPay(hand, WONDERS[w].start));
  if (wonder) return { type: 'claimWonder', wonder };

  // Builds, best first.
  if (legal.cities.length && canPay(hand, COSTS.city))
    return { type: 'upgradeCity', corner: best(legal.cities, (c) => cornerValue(s, pid, c), rng)! };
  if (legal.settlements.length && canPay(hand, COSTS.settlement))
    return { type: 'placeSettlement', corner: best(legal.settlements, (c) => cornerValue(s, pid, c), rng)! };

  const g = goal(s, pid);
  if (playable(s, pid, 'roadBuilding') && legal.roads.length + legal.ships.length >= 2) return { type: 'playDevCard', card: 'roadBuilding' };
  if (playable(s, pid, 'yearOfPlenty')) {
    const take = chooseGain(hand, 2, g);
    return { type: 'playDevCard', card: 'yearOfPlenty', resources: RESOURCES.flatMap((r) => Array<Resource>(take[r] ?? 0).fill(r)) };
  }
  if (playable(s, pid, 'knight') && (p.knightsPlayed >= 2 || rng() < 0.5)) return { type: 'playDevCard', card: 'knight' };

  // Roads/ships toward new spots, when there is nowhere to settle yet.
  const settledSpots = legal.settlements.length;
  if (!settledSpots && legal.roads.length && canPay(hand, COSTS.road) && p.piecesLeft.roads > 0)
    return { type: 'placeRoad', edge: best(legal.roads, (e) => edgeValue(s, pid, e), rng)! };
  if (!settledSpots && legal.ships.length && canPay(hand, COSTS.ship) && p.piecesLeft.ships > 0)
    return { type: 'placeShip', edge: best(legal.ships, (e) => edgeValue(s, pid, e), rng)! };

  // One bank trade that brings the goal closer, giving only spare cards.
  const need = RESOURCES.filter((r) => hand[r] < (g[r] ?? 0) && s.bank[r] > 0);
  if (need.length) {
    const give = RESOURCES.find((r) => hand[r] - (g[r] ?? 0) >= legal.rates[r]);
    if (give) return { type: 'bankTrade', give, receive: need[0] };
  }

  const wantsKnights = legal.canAttackFortress && warships < 4;
  if (s.devDeck.length && canPay(hand, COSTS.devCard) && (g === COSTS.devCard || wantsKnights || handTotal(hand) > 7))
    return { type: 'buyDevCard' };
  return { type: 'endTurn' };
}
