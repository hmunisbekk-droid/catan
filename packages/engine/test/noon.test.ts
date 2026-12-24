import { expect, test } from 'vitest';
import { Noon } from '../src';
function random(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
function players(count: number, offset = 0) {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i),
    name: 'Player ' + i,
    hero: Noon.cast[(i + offset) % 16].id,
    bot: true,
  }));
}
test('roles and hands are private, the Sheriff starts with one extra life', () => {
  const s = Noon.start(players(7), random(13));
  const p = Noon.actor(s);
  expect(p.role).toBe('sheriff');
  expect(p.max).toBe(Noon.hero(p.hero).baseLife + 1);
  const v = Noon.view(s, p.id);
  expect(v.players.filter((q) => q.role)).toHaveLength(1);
  expect(v.players.every((q) => !('hand' in q))).toBe(true);
  expect(v).not.toHaveProperty('deck');
  expect(() => Noon.advance(s, p.id, 500, random(9))).toThrow();
});
test('Kit returns one card privately', () => {
  const rng = random(88);
  let s = Noon.start(players(4), rng);
  s.active = 2;
  s = Noon.advance(s, '2', 0, rng);
  expect(Noon.view(s, '1').pending).toEqual([]);
  expect(Noon.view(s, '2').pending).toHaveLength(3);
  const top = s.pending[1];
  s = Noon.advance(s, '2', 1, rng);
  expect(s.deck.at(-1)).toEqual(top);
  expect(s.players[2].hand).toHaveLength(6);
});
test('all character rotations and player counts finish with all cards accounted for', () => {
  for (let i = 0; i < 32; i++) {
    const rng = random(385 + i);
    let s = Noon.start(players(4 + (i % 4), i), rng);
    for (let n = 0; n < 650 && !s.winner; n++) {
      s = Noon.advance(s, Noon.actor(s).id, Noon.bot(s, rng), rng);
      const cards = [...s.deck, ...s.pile, ...s.pending, ...s.players.flatMap((p) => p.hand.concat(p.gear))];
      expect(new Set(cards.map((c) => c.id)).size).toBe(80);
      expect(cards).toHaveLength(80);
    }
    expect(s.winner).toBeTruthy();
  }
}, 20000);

test('Slab requires two dodges and Janet can answer with shots', () => {
  const rng = random(82);
  let s = Noon.start(players(4, 8), rng);
  s.active = 1;
  s.phase = 'play';
  const [janet, slab] = s.players;
  for (const p of [janet, slab]) for (const c of p.hand) c.kind = 'shot';
  s = Noon.advance(
    s,
    slab.id,
    Noon.moves(s, slab.id).findIndex((m) => m.target === janet.id),
    rng,
  );
  expect(s.needed).toBe(2);
  expect(Noon.moves(s, slab.id)).toHaveLength(0);
  for (const n of [1, 0]) {
    s = Noon.advance(
      s,
      janet.id,
      Noon.moves(s, janet.id).findIndex((m) => m.verb === 'dodge'),
      rng,
    );
    expect(s.needed).toBe(n);
  }
  expect(s.phase).toBe('play');
  expect(s.players[0].hp).toBe(janet.max);
  expect(Noon.moves(s, slab.id).some((m) => m.verb === 'shoot')).toBe(false);
});
