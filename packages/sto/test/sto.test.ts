import { describe, expect, it } from 'vitest';
import { act, advance, botMove, cardPoints, createGame, newDeck, options, viewFor, type State } from '../src';

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
function seeded(seed = 1) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}
/** A game with set hands, top card and turn. */
function table(hands: string[][], topCard: string, turn = 0): State {
  const s = createGame(seats(hands.length), undefined, 0, seeded());
  s.players.forEach((p, i) => (p.hand = [...hands[i]]));
  const used = new Set([...hands.flat(), topCard]);
  s.deck = newDeck().filter((c) => !used.has(c));
  s.pile = [topCard];
  s.suit = topCard.slice(-1) as State['suit'];
  s.turn = turn;
  s.cover = false;
  s.drew = false;
  return s;
}

describe('101', () => {
  it('deals the hand size to everyone and turns up one card', () => {
    const s = createGame(seats(4), { handSize: 4, turnMs: 30000 }, 0, seeded());
    expect(s.players.every((p) => p.hand.length === 4)).toBe(true);
    expect(s.pile).toHaveLength(1);
    expect(s.deck).toHaveLength(36 - 17);
  });

  it('only cards of the same suit or rank, or a queen, can be played', () => {
    const s = table([['9H', '10S', 'QD', '8C'], ['6S']], '10H');
    expect(options(s).cards.sort()).toEqual(['10S', '9H', 'QD']);
    expect(() => act(s, 'p0', { type: 'play', card: '8C' })).toThrow('does not fit');
    expect(() => act(s, 'p1', { type: 'play', card: '6S' })).toThrow('not your turn');
  });

  it('a queen names the suit', () => {
    let s = table([['QD', '8C'], ['9C', '9S']], '10H');
    expect(() => act(s, 'p0', { type: 'play', card: 'QD' })).toThrow('Name a suit');
    s = act(s, 'p0', { type: 'play', card: 'QD', suit: 'C' });
    expect(s.suit).toBe('C');
    expect(viewFor(s, 'p1').playable).toEqual(['9C']);
  });

  it('draw once, then play the drawn card or pass', () => {
    let s = table([['8C', '7C'], ['9S', '9D']], '10H');
    s.deck.push('JH');
    expect(options(s).pass).toBe(false);
    s = act(s, 'p0', { type: 'draw' });
    expect(s.players[0].hand).toContain('JH');
    expect(options(s).draw).toBe(false);
    expect(options(s).pass).toBe(true);
    s = act(s, 'p0', { type: 'pass' });
    expect(s.turn).toBe(1);
  });

  it('a six must be covered by the same player, drawing until they can', () => {
    let s = table([['6H', '8C', '9C'], ['9S', '9D']], '10H');
    s.deck.push('KH', '7D');
    s = act(s, 'p0', { type: 'play', card: '6H' });
    expect(s.turn).toBe(0);
    expect(s.cover).toBe(true);
    expect(options(s).pass).toBe(false);
    s = act(s, 'p0', { type: 'draw' }); // 7D: no good
    expect(options(s).cards).toEqual([]);
    expect(options(s).draw).toBe(true);
    s = act(s, 'p0', { type: 'draw' }); // KH covers it
    s = act(s, 'p0', { type: 'play', card: 'KH' });
    expect(s.turn).toBe(1);
  });

  it('a seven makes the next player draw two and miss the turn; an ace skips', () => {
    let s = table([['7H', '9C', 'AC'], ['9S'], ['8D', '8S']], '10H');
    s = act(s, 'p0', { type: 'play', card: '7H' });
    expect(s.players[1].hand).toHaveLength(3);
    expect(s.turn).toBe(2);
    s = table([['AH', '9C'], ['9S'], ['8D']], '10H');
    s = act(s, 'p0', { type: 'play', card: 'AH' });
    expect(s.players[1].hand).toHaveLength(1);
    expect(s.turn).toBe(2);
  });

  it('the king of spades makes the next player draw four', () => {
    let s = table([['KS', '9C'], ['9H'], ['8D']], '10S');
    s = act(s, 'p0', { type: 'play', card: 'KS' });
    expect(s.players[1].hand).toHaveLength(5);
    expect(s.turn).toBe(2);
  });

  it('going out scores the others; a queen to finish takes points off', () => {
    let s = table([['QH'], ['AS', 'KS'], ['6D', 'JD']], '10H');
    s.players[0].score = 30;
    s = act(s, 'p0', { type: 'play', card: 'QH', suit: 'D' });
    expect(s.phase).toBe('pause');
    expect(s.players.map((p) => p.score)).toEqual([10, 51, 8]);
    expect(s.last?.added).toEqual({ p0: -20, p1: 51, p2: 8 });
    expect(cardPoints('QS')).toBe(3);
  });

  it('exactly 101 resets to 0; over 101 is out; the last one in wins', () => {
    let s = table([['9H'], ['AS', 'KS'], ['10D']], '10H');
    s.players[1].score = 60;
    s.players[2].score = 91;
    s = act(s, 'p0', { type: 'play', card: '9H' });
    expect(s.players[1].out).toBe(true);
    expect(s.players[2].score).toBe(0);
    expect(s.phase).toBe('pause');
    s.players[2].score = 100;
    s.phase = 'play';
    s.players[0].hand = ['9H'];
    s.players[2].hand = ['8D'];
    s.pile = ['10H'];
    s.suit = 'H';
    s.turn = 0;
    s = act(s, 'p0', { type: 'play', card: '9H' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('p0');
  });

  it('the next round is dealt after the pause, skipping players who are out', () => {
    let s = table([['9H'], ['AS', 'KS'], ['10D']], '10H');
    s.players[1].score = 90;
    s = act(s, 'p0', { type: 'play', card: '9H' }, 1000);
    expect(advance(s, 2000)).toBeNull();
    s = advance(s, 1000 + 6000, seeded(3))!;
    expect(s.round).toBe(2);
    expect(s.players[1].hand).toHaveLength(0);
    expect(s.players[s.turn].out).toBe(false);
  });

  it('a player who runs out of time draws, then passes', () => {
    let s = table([['8C'], ['9S']], '10H');
    s.endsAt = 100;
    s = advance(s, 200)!;
    expect(s.drew).toBe(true);
  });

  it('hands stay hidden from other players', () => {
    const s = createGame(seats(3), undefined, 0, seeded());
    const v = viewFor(s, 'p1');
    expect(v.hand).toHaveLength(5);
    expect(JSON.stringify(v)).not.toContain(JSON.stringify(s.players[0].hand));
    expect(viewFor(s, null).hand).toEqual([]);
  });

  it('bots always finish a game', () => {
    for (let g = 0; g < 40; g++) {
      const rng = seeded(g + 7);
      let s = createGame(
        seats(2 + (g % 5)).map((p) => ({ ...p, bot: true })),
        undefined,
        0,
        rng,
      );
      let now = 0;
      for (let step = 0; step < 20000 && s.phase !== 'over'; step++) {
        now += 1000;
        s = advance(s, now, rng) ?? s;
        if (s.phase === 'play') expect(() => botMove(s)).not.toThrow();
      }
      expect(s.phase).toBe('over');
      const cards = s.players.flatMap((p) => p.hand).length + s.deck.length + s.pile.length;
      expect(cards).toBe(36);
    }
  });
});
