import { describe, expect, it } from 'vitest';
import {
  act,
  advance,
  canRead,
  chatChannels,
  cleanSettings,
  createGame,
  DEFAULT_SETTINGS,
  rolesFor,
  targetsFor,
  viewFor,
  voters,
  winnerOf,
  type Role,
  type Settings,
  type State,
} from '../src';

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Player ${i}` }));

/** A game with roles dealt in this order (p0 gets the first). */
function game(roles: Role[], settings: Partial<Settings> = {}): State {
  const s = createGame(seats(roles.length), { ...DEFAULT_SETTINGS, ...settings }, 0, () => 0.5);
  s.players.forEach((p, i) => (p.role = roles[i]));
  return s;
}
const by = (s: State, role: Role) => s.players.filter((p) => p.role === role).map((p) => p.id);
const alive = (s: State) => s.players.filter((p) => p.alive).map((p) => p.id);

/** Everyone not given a choice does the do-nothing move, so the night ends. */
function night(s: State, picks: Partial<Record<Role, string>> & { donCheck?: string; check?: string }) {
  for (const p of s.players.filter((p) => p.alive)) {
    if (s.phase !== 'night') break;
    const pick = (a: Parameters<typeof targetsFor>[2], want?: string) => {
      const t = want ?? targetsFor(s, p.id, a)[0];
      if (t && s.phase === 'night') s = act(s, p.id, { type: 'night', ability: a, target: t }, 1);
    };
    if (p.role === 'mafia' || p.role === 'maniac') pick('kill', picks[p.role]);
    else if (p.role === 'don') {
      pick('kill', picks.don ?? picks.mafia);
      pick('donCheck', picks.donCheck);
    } else if (p.role === 'sheriff') pick('check', picks.check);
    else if (p.role === 'doctor') pick('heal', picks.doctor);
    else if (p.role === 'lover') pick('visit', picks.lover);
    else if (p.role === 'bodyguard') pick('guard', picks.bodyguard);
    else pick('suspect');
  }
  return s;
}

const SIX: Role[] = ['don', 'mafia', 'sheriff', 'doctor', 'civilian', 'civilian'];

describe('mafia', () => {
  it('deals the right roles for every table size', () => {
    expect(rolesFor(6, [])).toEqual(['don', 'mafia', 'sheriff', 'doctor', 'civilian', 'civilian']);
    expect(rolesFor(9, []).filter((r) => r === 'mafia' || r === 'don')).toHaveLength(3);
    expect(rolesFor(12, ['maniac', 'lover', 'bodyguard'])).toEqual(expect.arrayContaining(['maniac', 'lover', 'bodyguard']));
    expect(rolesFor(12, []).filter((r) => r === 'mafia' || r === 'don')).toHaveLength(4);
    // Extras never leave fewer than two civilians.
    expect(rolesFor(6, ['maniac', 'lover', 'bodyguard']).filter((r) => r === 'civilian').length).toBeGreaterThanOrEqual(2);
    expect(() => rolesFor(5, [])).toThrow();
    expect(() => rolesFor(13, [])).toThrow();
    for (let n = 6; n <= 12; n++) expect(rolesFor(n, ['maniac', 'lover', 'bodyguard'])).toHaveLength(n);
  });

  it('keeps settings to the offered choices', () => {
    expect(cleanSettings({ dayMs: 7, extras: ['maniac', 'wizard'], revealRoles: false })).toMatchObject({
      dayMs: DEFAULT_SETTINGS.dayMs,
      extras: ['maniac'],
      revealRoles: false,
    });
  });

  it('the Mafia kills at night unless the Doctor saves the victim', () => {
    let s = game(SIX);
    s = night(s, { don: 'p4', doctor: 'p5' });
    expect(s.phase).toBe('day');
    expect(alive(s)).not.toContain('p4');
    expect(s.log.at(-1)).toMatchObject({ k: 'died', id: 'p4', role: 'civilian' });

    s = game(SIX);
    s = night(s, { don: 'p4', doctor: 'p4' });
    expect(alive(s)).toHaveLength(6);
    expect(s.log.some((l) => l.k === 'quiet')).toBe(true);
  });

  it('the Doctor may not save the same person two nights running', () => {
    let s = game(SIX);
    s = night(s, { don: 'p4', doctor: 'p5' });
    s = advance(advance(s, s.endsAt)!, Infinity)!; // talk, then a vote nobody casts
    expect(s.phase).toBe('night');
    expect(targetsFor(s, 'p3', 'heal')).not.toContain('p5');
    expect(() => act(s, 'p3', { type: 'night', ability: 'heal', target: 'p5' }, 1)).toThrow();
  });

  it('the Sheriff and the Don learn the truth privately', () => {
    let s = game(SIX);
    s = night(s, { don: 'p4', check: 'p1', donCheck: 'p2' });
    expect(viewFor(s, 'p2').checks).toEqual([{ round: 1, ability: 'check', target: 'p1', found: true }]);
    expect(viewFor(s, 'p0').checks).toEqual([{ round: 1, ability: 'donCheck', target: 'p2', found: true }]);
    expect(viewFor(s, 'p5').checks).toEqual([]);
  });

  it('the Don decides the kill; without the Don the most votes do', () => {
    let s = game(['don', 'mafia', 'mafia', 'sheriff', 'doctor', 'civilian', 'civilian', 'civilian', 'civilian']);
    s = act(s, 'p1', { type: 'night', ability: 'kill', target: 'p6' }, 1);
    s = act(s, 'p2', { type: 'night', ability: 'kill', target: 'p6' }, 1);
    s = night(s, { don: 'p7', doctor: 'p3' });
    expect(alive(s)).not.toContain('p7');
    expect(alive(s)).toContain('p6');
  });

  it('the Lover stops the visited player for one night and their vote the next day', () => {
    let s = game(['don', 'mafia', 'sheriff', 'doctor', 'lover', 'civilian', 'civilian']);
    s = night(s, { don: 'p5', lover: 'p0', doctor: 'p6' });
    // The Don was busy, so the other mafioso's pick (the first target) counts.
    expect(alive(s)).toContain('p5');
    expect(s.silenced).toEqual(['p0']);
    s = advance(s, s.endsAt)!;
    expect(voters(s)).not.toContain('p0');
    expect(viewFor(s, 'p0').canVote).toBe(false);
  });

  it('the Bodyguard takes the shot meant for the guarded player', () => {
    let s = game(['don', 'mafia', 'sheriff', 'doctor', 'bodyguard', 'civilian', 'civilian']);
    s = night(s, { don: 'p5', bodyguard: 'p5', doctor: 'p6' });
    expect(alive(s)).toContain('p5');
    expect(alive(s)).not.toContain('p4');
  });

  it('the Maniac kills on his own and wins when one other is left', () => {
    let s = game(['don', 'mafia', 'sheriff', 'doctor', 'maniac', 'civilian', 'civilian', 'civilian']);
    s = night(s, { don: 'p5', maniac: 'p6', doctor: 'p7' });
    expect(alive(s)).not.toContain('p5');
    expect(alive(s)).not.toContain('p6');
    s.players.forEach((p) => (p.alive = p.id === 'p4' || p.id === 'p7'));
    expect(winnerOf(s)).toBe('maniac');
  });

  it('day: talk, everyone ready starts the vote early, most votes is out', () => {
    let s = night(game(SIX), { don: 'p4', doctor: 'p4' });
    for (const id of alive(s)) s = act(s, id, { type: 'ready' }, 2);
    expect(s.phase).toBe('vote');
    for (const id of ['p2', 'p3', 'p4', 'p5']) s = act(s, id, { type: 'vote', target: 'p0' }, 3);
    s = act(s, 'p0', { type: 'vote', target: 'p2' }, 3);
    s = act(s, 'p1', { type: 'vote', target: null }, 3);
    expect(alive(s)).not.toContain('p0');
    expect(s.log.find((l) => l.k === 'votedOut')).toMatchObject({ id: 'p0', votes: 4, role: 'don' });
    expect(s.phase).toBe('night');
  });

  it('a tied vote sends nobody out', () => {
    let s = night(game(SIX), { don: 'p4', doctor: 'p4' });
    s = advance(s, s.endsAt)!;
    s = act(s, 'p2', { type: 'vote', target: 'p0' }, 3);
    s = act(s, 'p3', { type: 'vote', target: 'p1' }, 3);
    s = advance(s, s.endsAt)!;
    expect(alive(s)).toHaveLength(6);
    expect(s.log.some((l) => l.k === 'noVerdict')).toBe(true);
  });

  it('the town wins when every killer is gone; the Mafia when it equals the rest', () => {
    const s = game(SIX);
    s.players.forEach((p) => (p.alive = !['don', 'mafia'].includes(p.role)));
    expect(winnerOf(s)).toBe('town');
    s.players.forEach((p, i) => (p.alive = i < 4)); // don, mafia, sheriff, doctor
    expect(winnerOf(s)).toBe('mafia');
  });

  it('a whole game always ends', () => {
    for (let seed = 1; seed < 40; seed++) {
      let x = seed;
      const rng = () => ((x = (x * 16807) % 2147483647) / 2147483647);
      const n = 6 + (seed % 7);
      let s = createGame(seats(n), { ...DEFAULT_SETTINGS, extras: ['maniac', 'lover', 'bodyguard'] }, 0, rng);
      let t = 0;
      for (let step = 0; step < 2000 && !s.over; step++) {
        t += 1000;
        const p = s.players.filter((p) => p.alive)[Math.floor(rng() * s.players.filter((p) => p.alive).length)];
        try {
          if (s.phase === 'night') {
            const v = viewFor(s, p.id).abilities.find((a) => !a.chosen && a.targets.length);
            if (v) s = act(s, p.id, { type: 'night', ability: v.ability, target: v.targets[Math.floor(rng() * v.targets.length)] }, t, rng);
          } else if (s.phase === 'day') s = act(s, p.id, { type: 'ready' }, t, rng);
          else if (viewFor(s, p.id).canVote) {
            const others = s.players.filter((o) => o.alive && o.id !== p.id);
            s = act(s, p.id, { type: 'vote', target: rng() < 0.2 ? null : others[Math.floor(rng() * others.length)].id }, t, rng);
          }
        } catch {
          // a random move that isn't allowed right now
        }
        s = advance(s, t + 200_000, rng) ?? s;
      }
      expect(s.over).toBe(true);
    }
  });

  it('nobody sees a role they should not', () => {
    const s = night(game(SIX), { don: 'p4', doctor: 'p5' });
    const civ = viewFor(s, 'p5');
    expect(civ.players.filter((p) => p.role).map((p) => p.id).sort()).toEqual(['p4', 'p5']); // self, and the dead
    const maf = viewFor(s, 'p1');
    expect(maf.players.filter((p) => p.role).map((p) => p.id).sort()).toEqual(['p0', 'p1', 'p4']);
    expect(viewFor(s, null).players.filter((p) => p.role).map((p) => p.id)).toEqual(['p4']);
    expect(viewFor(s, 'p4').everything).toBe(true); // the dead see all
    const hidden = night(game(SIX, { revealRoles: false }), { don: 'p4', doctor: 'p5' });
    expect(viewFor(hidden, 'p5').players.find((p) => p.id === 'p4')?.role).toBeNull();
    expect(hidden.log.find((l) => l.k === 'died')).not.toHaveProperty('role', 'civilian');
  });

  it('chat: town by day, the Mafia among itself, the dead apart', () => {
    let s = game(SIX);
    expect(chatChannels(s, 'p5')).toEqual([]); // night: the town sleeps
    expect(chatChannels(s, 'p0')).toEqual(['mafia']);
    s = night(s, { don: 'p4', doctor: 'p5' });
    expect(chatChannels(s, 'p5')).toEqual(['town']);
    expect(chatChannels(s, 'p4')).toEqual(['dead']);
    expect(canRead(s, 'p5', 'mafia')).toBe(false);
    expect(canRead(s, 'p1', 'mafia')).toBe(true);
    expect(canRead(s, 'p5', 'dead')).toBe(false);
    expect(canRead(s, 'p4', 'dead')).toBe(true);
    expect(canRead(s, null, 'mafia')).toBe(false);
  });
});
