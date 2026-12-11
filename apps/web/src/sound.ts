// Game sounds, synthesized with the Web Audio API (no audio files).
import { useEffect, useRef } from 'react';
import type { GameView } from '@hex/engine';
import { useStore } from './store';

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!useStore.getState().soundOn) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

// Browsers only allow audio after a user gesture: unlock on the first one.
if (typeof window !== 'undefined') {
  const unlock = () => {
    audio();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

function tone(c: AudioContext, freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine', slideTo?: number) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext, at: number, dur: number, vol: number, freq: number, q = 1) {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(at, Math.random() * 0.3);
  src.stop(at + dur + 0.02);
}

export type Sound = 'dice' | 'build' | 'road' | 'gain' | 'turn' | 'robber' | 'card' | 'trade' | 'win';

const SOUNDS: Record<Sound, (c: AudioContext, t: number) => void> = {
  // Dice rattling in a cup, then landing on the table.
  dice: (c, t) => {
    for (let i = 0; i < 9; i++) noise(c, t + i * 0.045 + Math.random() * 0.02, 0.03, 0.25, 2500 + Math.random() * 2000, 4);
    noise(c, t + 0.48, 0.07, 0.5, 900, 2);
    noise(c, t + 0.56, 0.06, 0.35, 1100, 2);
    tone(c, 180, t + 0.48, 0.08, 0.15, 'triangle');
  },
  // A wooden piece set down on the board.
  build: (c, t) => {
    tone(c, 220, t, 0.12, 0.35, 'triangle', 140);
    noise(c, t, 0.05, 0.4, 1400, 3);
    tone(c, 330, t + 0.09, 0.1, 0.18, 'triangle', 200);
  },
  road: (c, t) => {
    tone(c, 300, t, 0.08, 0.25, 'triangle', 200);
    noise(c, t, 0.04, 0.3, 1800, 3);
  },
  // Cards arriving: two soft bell notes.
  gain: (c, t) => {
    tone(c, 880, t, 0.25, 0.12);
    tone(c, 1320, t + 0.08, 0.3, 0.1);
  },
  turn: (c, t) => {
    tone(c, 523, t, 0.3, 0.18);
    tone(c, 784, t + 0.14, 0.45, 0.16);
  },
  robber: (c, t) => {
    tone(c, 110, t, 0.35, 0.4, 'sawtooth', 55);
    noise(c, t, 0.15, 0.3, 300, 1);
  },
  card: (c, t) => noise(c, t, 0.12, 0.3, 3500, 0.8),
  trade: (c, t) => {
    tone(c, 1046, t, 0.12, 0.12, 'triangle');
    tone(c, 1568, t + 0.07, 0.18, 0.1, 'triangle');
  },
  win: (c, t) => {
    [523, 659, 784, 1046].forEach((f, i) => tone(c, f, t + i * 0.13, i === 3 ? 0.8 : 0.2, 0.2, 'triangle'));
    tone(c, 1318, t + 0.52, 0.8, 0.08);
  },
};

export function play(s: Sound) {
  const c = audio();
  if (c) SOUNDS[s](c, c.currentTime + 0.01);
}

/** Plays a sound for each change between two game states. */
export function useGameSounds(g: GameView) {
  const prev = useRef<GameView | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = g;
    if (!p || p.id !== g.id) return;
    const count = (o: object) => Object.keys(o).length;
    const cities = (v: GameView) => Object.values(v.buildings).filter((b) => b.type === 'city').length;
    const dice = (v: GameView) => (v.turn.dice ? `${v.turn.number}-${v.turn.dice.join()}` : '');
    if (g.winner && !p.winner) return play('win');
    if (dice(g) && dice(g) !== dice(p)) {
      play('dice');
      const mine = g.me && g.lastProduction?.gains[g.me];
      if (mine && g.lastProduction!.n !== p.lastProduction?.n) setTimeout(() => play('gain'), 650);
      return;
    }
    if (count(g.buildings) > count(p.buildings) || cities(g) > cities(p)) return play('build');
    if (count(g.roads) > count(p.roads) || count(g.ships) > count(p.ships)) return play('road');
    if (g.board.robberHex !== p.board.robberHex || g.board.pirateHex !== p.board.pirateHex) return play('robber');
    if (g.devDeckCount < p.devDeckCount) return play('card');
    if (g.tradeOffers.length > p.tradeOffers.length) return play('trade');
  }, [g]);
}
