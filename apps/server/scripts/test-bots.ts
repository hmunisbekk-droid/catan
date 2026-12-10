/**
 * TEST-ONLY helper (not a game feature): fills a room with scripted random
 * players so one person can try a full game locally.
 *
 *   npm -w apps/server run bots -- <ROOMCODE> [count=2] [delayMs=400]
 *   npm -w apps/server run bots -- new:<mode> [count=3] [delayMs]   (bots host their own room)
 */
import { io } from 'socket.io-client';
import { RESOURCES, type Action, type GameView, type Hand } from '@hex/engine';

const [code, countArg, delayArg] = process.argv.slice(2);
if (!code) {
  console.error('usage: bots <ROOMCODE> [count] [delayMs]');
  process.exit(1);
}
const BASE = process.env.SERVER ?? 'http://localhost:3001';
let roomCode = code;
const count = Number(countArg ?? 2);
const delay = Number(delayArg ?? 400);
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const afford = (h: Hand, c: Partial<Hand>) => RESOURCES.every((r) => h[r] >= (c[r] ?? 0));

function randomCards(hand: Hand | null, n: number): Partial<Hand> {
  const pool = hand ? RESOURCES.flatMap((r) => Array(hand[r]).fill(r)) : [];
  const out: Partial<Hand> = {};
  for (let i = 0; i < n; i++) {
    const r = hand ? pool.splice(Math.floor(Math.random() * pool.length), 1)[0] : pick(RESOURCES);
    out[r as keyof Hand] = (out[r as keyof Hand] ?? 0) + 1;
  }
  return out;
}

function decide(g: GameView): Action | null {
  const me = g.players.find((p) => p.id === g.me);
  if (!me?.hand || !g.legal) return null; // not seated (spectating)
  const hand = me.hand;
  const legal = g.legal!;
  if (g.phase === 'discard' && g.pendingDiscards[me.id]) return { type: 'discard', cards: randomCards(hand, g.pendingDiscards[me.id]) };
  if (g.phase === 'goldChoice' && g.pendingGold[me.id]) return { type: 'chooseGold', cards: randomCards(null, g.pendingGold[me.id]) };
  if (g.phase === 'main' && g.turn.active !== me.id) {
    const o = g.tradeOffers.find((x) => x.to.includes(me.id) && !x.responses[me.id]);
    if (o) return { type: 'respondTrade', offerId: o.id, response: afford(hand, o.receive) && Math.random() < 0.5 ? 'accept' : 'decline' };
  }
  if (g.turn.active !== me.id) return null;
  switch (g.phase) {
    case 'setup':
      if (g.setup!.step === 'settlement') return { type: 'placeSettlement', corner: pick(legal.settlements) };
      return legal.roads.length ? { type: 'placeRoad', edge: pick(legal.roads) } : { type: 'placeShip', edge: pick(legal.ships) };
    case 'roll':
      return g.turn.freeRoads ? { type: 'skipFreeRoads' } : { type: 'rollDice' };
    case 'moveRobber':
      return { type: 'moveRobber', hex: pick(legal.robber) };
    case 'steal':
      return { type: 'steal', target: pick(g.robber!.candidates) };
    case 'main': {
      if (g.turn.freeRoads) return legal.roads.length ? { type: 'placeRoad', edge: pick(legal.roads) } : { type: 'skipFreeRoads' };
      const counters = g.tradeOffers.filter((o) => o.to.includes(me.id) && o.counterTo !== null);
      if (counters.length) return { type: 'respondTrade', offerId: counters[0].id, response: 'decline' };
      const opts: Action[] = [];
      if (legal.cities.length && afford(hand, { ore: 3, grain: 2 })) opts.push({ type: 'upgradeCity', corner: pick(legal.cities) });
      if (legal.settlements.length && afford(hand, { brick: 1, lumber: 1, wool: 1, grain: 1 })) opts.push({ type: 'placeSettlement', corner: pick(legal.settlements) });
      if (legal.roads.length && afford(hand, { brick: 1, lumber: 1 }) && Math.random() < 0.6) opts.push({ type: 'placeRoad', edge: pick(legal.roads) });
      if (legal.ships.length && afford(hand, { lumber: 1, wool: 1 }) && Math.random() < 0.4) opts.push({ type: 'placeShip', edge: pick(legal.ships) });
      if (g.devDeckCount && afford(hand, { ore: 1, wool: 1, grain: 1 }) && Math.random() < 0.5) opts.push({ type: 'buyDevCard' });
      for (const r of RESOURCES) {
        if (hand[r] >= legal.rates[r] + 1) opts.push({ type: 'bankTrade', give: r, receive: pick(RESOURCES.filter((x) => x !== r)) });
      }
      return opts.length ? pick(opts) : { type: 'endTurn' };
    }
  }
  return null;
}

async function bot(i: number) {
  const res = await fetch(`${BASE}/api/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `TestBot${i + 1}` }),
  });
  const { token, id: myId } = (await res.json()) as { token: string; id: string };
  if (i === 0 && code.startsWith('new')) {
    const r = await fetch(`${BASE}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ settings: { mode: code.split(':')[1] ?? 'base' } }),
    });
    roomCode = ((await r.json()) as { code: string }).code;
    console.log(`Room ${roomCode} — watch at http://localhost:5173/room/${roomCode}?spectate`);
    for (let k = 1; k < count; k++) void bot(k);
  }
  const host = i === 0 && code.startsWith('new');
  const socket = io(BASE, { auth: { token } });
  let pending: NodeJS.Timeout | null = null;
  let readied = false;
  socket.on('connect', () => socket.emit('room:join', { code: roomCode.toUpperCase() }));
  socket.on('room:notFound', () => {
    console.error('room not found');
    process.exit(1);
  });
  socket.on('room:state', (room: { status: string; seats: { id: string; ready: boolean }[] }) => {
    if (host && room.status === 'lobby' && room.seats.length >= count && room.seats.every((x) => x.ready)) socket.emit('room:start');
    // Settings changes un-ready everyone: ready up again.
    if (room.seats.some((x) => x.id === myId && !x.ready)) readied = false;
    if (room.status === 'lobby' && !readied) {
      readied = true;
      socket.emit('room:ready', { ready: true });
    }
    if (room.status !== 'lobby') readied = false;
  });
  socket.on('game:error', (e: { message: string }) => console.log(`bot${i + 1}:`, e.message));
  socket.on('game:state', (g: GameView) => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      const a = decide(g);
      if (a) socket.emit('game:action', { version: g.version, action: a });
    }, delay);
  });
}

if (code.startsWith('new')) void bot(0);
else {
  for (let i = 0; i < count; i++) void bot(i);
  console.log(`${count} test bots joining ${code}…`);
}
