// Every game-log line and error the engine produces must come out translated in Uzbek and
// Russian, and unchanged in English. Plays bot games in every mode to collect real lines.
import { describe, expect, it } from 'vitest';
import { MODES, applyAction, autoAction, botAction, createGame, waitingOn, type Action, type GameState, type Mode, type Rng } from '@hex/engine';
import { en } from '../src/i18n/en';
import { uz } from '../src/i18n/uz';
import { ru } from '../src/i18n/ru';
import { plain, translateLog, translateMessage } from '../src/i18n/messages';

function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLAYERS = [
  { id: 'a', name: 'Ann', color: 'red' as const },
  { id: 'b', name: 'Bob', color: 'blue' as const },
  { id: 'c', name: 'Cat', color: 'white' as const },
  { id: 'd', name: 'Dan', color: 'orange' as const },
];

/** All log lines (public and private) of a four-bot game. */
function lines(mode: Mode, seed: number): string[] {
  const rng = seeded(seed);
  let s: GameState = createGame({ id: `i18n-${mode}-${seed}`, players: PLAYERS, settings: { mode, tokenMethod: 'random', separatePhases: false, turnTimer: 0 }, rng, now: 0 });
  for (let i = 0; i < 6000 && s.phase !== 'ended'; i++) {
    const pid = waitingOn(s)[0];
    try {
      s = applyAction(s, pid, botAction(s, pid, rng) as Action, rng, 0);
    } catch {
      const auto = autoAction(s, rng)!;
      s = applyAction(s, auto.pid, auto.action, rng, 0);
    }
  }
  return s.log.flatMap((l) => [l.text, ...Object.values(l.private ?? {})]);
}

const all = [...new Set(MODES.flatMap((m) => [1, 2, 3].flatMap((seed) => lines(m.id, seed))))];

describe('game log translations', () => {
  it('English comes back exactly as the engine wrote it', () => {
    const changed = all.filter((l) => plain(translateLog(l, en, en), en).replace(/(\d+) (brick|lumber|wool|grain|ore)/gi, (_, n, r) => `${n} ${r.toLowerCase()}`) !== l);
    expect(changed).toEqual([]);
  });

  for (const [name, t] of [['Uzbek', uz], ['Russian', ru]] as const) {
    it(`every line is translated into ${name}`, () => {
      const missed = all.filter((l) => translateLog(l, t, en) === translateLog(l, en, en));
      expect(missed).toEqual([]);
    });
  }

  it('covers a wide range of lines', () => {
    expect(all.length).toBeGreaterThan(150);
  });
});

describe('error translations', () => {
  const engineErrors = [
    'Not enough resources',
    'It is not your turn',
    'Illegal settlement spot',
    'Illegal road spot',
    'Ann no longer has those cards',
    'The bank has no ore',
    'You need 4 lumber',
    'Choose exactly 2',
    'Discard exactly 4 cards',
    'No roads left',
    'Not allowed now (roll)',
    'The game has already started',
    'Nickname must be 3–16 characters (no profanity).',
    'Request failed (500)',
  ];
  for (const [name, t] of [['Uzbek', uz], ['Russian', ru]] as const) {
    it(`known messages are translated into ${name}`, () => {
      const missed = engineErrors.filter((m) => translateMessage(m, t, en) === m);
      expect(missed).toEqual([]);
      expect(translateMessage('You need 4 lumber', t, en)).toContain(t.res.lumber.toLowerCase());
    });
  }
  it('unknown messages pass through unchanged', () => {
    expect(translateMessage('Brand new message', ru, en)).toBe('Brand new message');
  });
});
