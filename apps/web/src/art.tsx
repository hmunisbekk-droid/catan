/**
 * Hand-drawn SVG art for the board and cards. Everything is original vector art,
 * drawn around (0,0) for a pointy-top hex of radius 60 (the board's unit).
 */
import type { ReactNode } from 'react';
import type { Resource } from '@hex/engine';

// ------------------------------------------------------------------ colors

export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)),
  );
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** Tiny deterministic random, so each terrain is drawn the same way every time. */
function rand(seed: number) {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 2 ** 32;
  };
}

/** Points inside the hex, away from the number token in the middle. */
function scatter(seed: number, n: number, keepOut = 26): [number, number][] {
  const r = rand(seed);
  const out: [number, number][] = [];
  for (let tries = 0; out.length < n && tries < 400; tries++) {
    const x = (r() * 2 - 1) * 44;
    const y = (r() * 2 - 1) * 46;
    // Stay inside the hex (pointy top): |x| <= 52 and |y| <= 60 - |x|/sqrt3, with a margin.
    if (Math.abs(y) > 50 - Math.abs(x) * 0.577) continue;
    if (Math.hypot(x, y - 6) < keepOut) continue;
    if (out.some(([a, b]) => Math.hypot(a - x, b - y) < 13)) continue;
    out.push([x, y]);
  }
  return out.sort((a, b) => a[1] - b[1]);
}

export const HEX_PATH = 'M0,-60 L51.96,-30 L51.96,30 L0,60 L-51.96,30 L-51.96,-30 Z';

// ------------------------------------------------------------------ terrain

function Pine({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x},${y}) scale(${s})`}>
      <ellipse cx={2} cy={9} rx={8} ry={2.5} fill="rgba(0,0,0,0.25)" />
      <rect x={-1.5} y={3} width={3} height={6} fill="#5b3a1e" />
      <path d="M0,-16 L9,2 L-9,2 Z" fill="url(#pine)" />
      <path d="M0,-12 L7,-2 L-7,-2 Z" fill="url(#pine)" />
      <path d="M0,-16 L9,2 L0,2 Z" fill="rgba(0,0,0,0.18)" />
    </g>
  );
}

function Sheep({ x, y, flip }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x},${y}) scale(${flip ? -1 : 1},1)`}>
      <ellipse cx={0} cy={6} rx={8} ry={2} fill="rgba(0,0,0,0.22)" />
      <line x1={-4} y1={2} x2={-4} y2={6} stroke="#2a2a2a" strokeWidth={1.4} />
      <line x1={3} y1={2} x2={3} y2={6} stroke="#2a2a2a" strokeWidth={1.4} />
      <g fill="#f7f4ec" stroke="#cfc8b6" strokeWidth={0.6}>
        <circle cx={-4} cy={-1} r={3.6} />
        <circle cx={0} cy={-2.5} r={3.8} />
        <circle cx={4} cy={-1} r={3.6} />
        <circle cx={0} cy={1} r={3.8} />
      </g>
      <ellipse cx={7.5} cy={-2} rx={2.4} ry={1.9} fill="#2a2a2a" />
    </g>
  );
}

function Peak({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g transform={`translate(${x},${y})`}>
      <path d={`M${-w},0 L0,${-h} L${w},0 Z`} fill="#7d8186" />
      <path d={`M0,${-h} L${w},0 L${w * 0.15},0 Z`} fill="#5c6065" />
      <path d={`M${-w * 0.33},${-h * 0.67} L0,${-h} L${w * 0.33},${-h * 0.67} L${w * 0.12},${-h * 0.6} L0,${-h * 0.72} L${-w * 0.15},${-h * 0.58} Z`} fill="#f4f6f8" />
      <path d={`M${-w * 0.55},${-h * 0.2} L${-w * 0.3},${-h * 0.42} M${w * 0.3},${-h * 0.25} L${w * 0.55},${-h * 0.1}`} stroke="#4c5055" strokeWidth={1} />
    </g>
  );
}

function Bricks({ x, y }: { x: number; y: number }) {
  const row = (yy: number, off: number, n: number) =>
    Array.from({ length: n }, (_, i) => (
      <rect key={`${yy}-${i}`} x={off + i * 7} y={yy} width={6.4} height={3.6} rx={0.6} fill="#b5532c" stroke="#6e2c14" strokeWidth={0.6} />
    ));
  return (
    <g transform={`translate(${x},${y})`}>
      <ellipse cx={10} cy={13} rx={14} ry={2.5} fill="rgba(0,0,0,0.25)" />
      {row(8, 0, 3)}
      {row(4, 3.5, 2)}
      {row(0, 7, 1)}
    </g>
  );
}

const TERRAIN_ART: Record<string, () => ReactNode> = {
  forest: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-forest)" />
      {scatter(11, 7, 18).map(([x, y], i) => (
        <ellipse key={`b${i}`} cx={x} cy={y + 4} rx={9} ry={5} fill="rgba(20,50,20,0.35)" />
      ))}
      {scatter(3, 14).map(([x, y], i) => (
        <Pine key={i} x={x} y={y} s={0.85 + ((i * 37) % 10) / 30} />
      ))}
    </>
  ),
  pasture: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-pasture)" />
      {scatter(21, 18, 20).map(([x, y], i) => (
        <path key={`t${i}`} d={`M${x - 3},${y} q1,-4 2,-5 M${x},${y} q0,-5 0,-6 M${x + 3},${y} q-1,-4 -2,-5`} stroke="#5f8f2e" strokeWidth={1} fill="none" />
      ))}
      <path d="M-40,-14 L-14,-30 M-38,-10 L-12,-26" stroke="#8a6a3e" strokeWidth={1.2} />
      {[-40, -31, -22, -13].map((x, i) => (
        <line key={`f${i}`} x1={x} y1={-15 - i * 4.5} x2={x} y2={-8 - i * 4.5} stroke="#6e5230" strokeWidth={1.6} />
      ))}
      <Sheep x={22} y={-22} />
      <Sheep x={-26} y={26} flip />
      <Sheep x={28} y={30} />
    </>
  ),
  fields: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-fields)" />
      <path d={HEX_PATH} fill="url(#furrows)" />
      {scatter(5, 5, 26).map(([x, y], i) => (
        <g key={i} transform={`translate(${x},${y})`}>
          <ellipse cx={0} cy={7} rx={6} ry={1.8} fill="rgba(0,0,0,0.2)" />
          <path d="M-4,6 L-1,-7 M0,6 L0,-9 M4,6 L1,-7" stroke="#a8781f" strokeWidth={1.3} />
          <ellipse cx={0} cy={-8} rx={3.2} ry={4.5} fill="#f3d36b" stroke="#b98a25" strokeWidth={0.7} />
          <line x1={-4} y1={0} x2={4} y2={0} stroke="#8a5d14" strokeWidth={1.4} />
        </g>
      ))}
    </>
  ),
  hills: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-hills)" />
      <path d="M-60,-6 Q-30,-34 0,-10 T60,-14 L60,60 L-60,60 Z" fill="#b0603a" opacity={0.7} />
      <path d="M-60,22 Q-26,-2 8,20 T60,16 L60,60 L-60,60 Z" fill="#9a4f2e" opacity={0.75} />
      <path d="M-60,-6 Q-30,-34 0,-10" stroke="#d99366" strokeWidth={1.5} fill="none" />
      <path d="M-60,22 Q-26,-2 8,20" stroke="#c27a52" strokeWidth={1.5} fill="none" />
      <ellipse cx={-22} cy={-30} rx={9} ry={4} fill="#7a3a1f" />
      <Bricks x={14} y={-38} />
      <Bricks x={-36} y={8} />
    </>
  ),
  mountains: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-mountains)" />
      <Peak x={-18} y={-8} w={24} h={38} />
      <Peak x={20} y={-14} w={22} h={34} />
      <Peak x={-30} y={34} w={18} h={24} />
      <Peak x={30} y={36} w={16} h={22} />
      {scatter(9, 10, 22).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y + 8} r={1.4} fill="#4e5256" />
      ))}
    </>
  ),
  desert: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-desert)" />
      {[-30, -10, 12, 32].map((y, i) => (
        <path key={i} d={`M-52,${y} q18,-10 34,0 t34,0 t34,0`} stroke="#c9a462" strokeWidth={1.6} fill="none" opacity={0.8} />
      ))}
      <g transform="translate(-28,-26)">
        <ellipse cx={1} cy={9} rx={5} ry={1.5} fill="rgba(0,0,0,0.2)" />
        <rect x={-2} y={-8} width={4} height={17} rx={2} fill="#5f8a4a" />
        <path d="M-2,0 h-4 v-6" stroke="#5f8a4a" strokeWidth={3} fill="none" strokeLinecap="round" />
        <path d="M2,-2 h4 v-5" stroke="#5f8a4a" strokeWidth={3} fill="none" strokeLinecap="round" />
      </g>
      <ellipse cx={30} cy={30} rx={6} ry={3.5} fill="#a8865a" />
      <ellipse cx={25} cy={33} rx={4} ry={2.5} fill="#8d6e48" />
    </>
  ),
  gold: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-goldrock)" />
      <path d="M-52,-20 C-20,-10 -10,20 20,22 S50,40 52,40" stroke="#4e8db8" strokeWidth={9} fill="none" opacity={0.85} />
      <path d="M-52,-20 C-20,-10 -10,20 20,22 S50,40 52,40" stroke="#9fd0ee" strokeWidth={2} fill="none" opacity={0.7} />
      {scatter(17, 9, 22).map(([x, y], i) => (
        <g key={i} transform={`translate(${x},${y})`}>
          <path d="M-4,2 L-1,-3 L4,-1 L3,3 Z" fill="#f2c230" stroke="#9a6d00" strokeWidth={0.8} />
          <path d="M-1,-3 L1,-1 L4,-1" stroke="#fff2b0" strokeWidth={0.8} fill="none" />
        </g>
      ))}
      <path d="M26,-30 l2,-6 l2,6 l6,2 l-6,2 l-2,6 l-2,-6 l-6,-2 Z" fill="#fff8d6" />
      <path d="M-30,30 l1.5,-4 l1.5,4 l4,1.5 l-4,1.5 l-1.5,4 l-1.5,-4 l-4,-1.5 Z" fill="#fff8d6" />
    </>
  ),
  fog: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-fog)" />
      {[[-20, -24, 14], [10, -30, 12], [24, -8, 15], [-26, 10, 13], [0, 30, 16], [28, 30, 11]].map(([x, y, r], i) => (
        <g key={i} fill="#fbfcfd" opacity={0.85}>
          <circle cx={x} cy={y} r={r} />
          <circle cx={x + r * 0.8} cy={y + 3} r={r * 0.7} />
          <circle cx={x - r * 0.8} cy={y + 4} r={r * 0.6} />
        </g>
      ))}
    </>
  ),
  village: () => (
    <>
      <path d={HEX_PATH} fill="url(#g-village)" />
      {[[-22, -22], [18, -26], [-28, 22], [24, 22]].map(([x, y], i) => (
        <g key={i} transform={`translate(${x},${y})`}>
          <ellipse cx={1} cy={9} rx={10} ry={2.5} fill="rgba(0,0,0,0.25)" />
          <rect x={-8} y={-2} width={16} height={10} fill="#c9a375" stroke="#6e5230" strokeWidth={0.8} />
          <path d="M-11,-1 L0,-12 L11,-1 Z" fill="#d9b25a" stroke="#8a6a26" strokeWidth={0.8} />
          <rect x={-2} y={2} width={4} height={6} fill="#5b3a1e" />
        </g>
      ))}
    </>
  ),
};

export function hasTerrainArt(terrain: string) {
  return terrain in TERRAIN_ART;
}

// ------------------------------------------------------------------ defs

const grad = (id: string, a: string, b: string, c?: string) => (
  <radialGradient id={id} cx="45%" cy="35%" r="75%">
    <stop offset="0%" stopColor={a} />
    {c && <stop offset="60%" stopColor={b} />}
    <stop offset="100%" stopColor={c ?? b} />
  </radialGradient>
);

/** Gradients, patterns, filters and terrain art the board refers to by id. */
export function BoardDefs() {
  return (
    <defs>
      {grad('g-forest', '#4f8a3c', '#2f5a28', '#244a20')}
      {grad('g-pasture', '#b6dc72', '#8dbf4f', '#6e9e38')}
      {grad('g-fields', '#f4d77c', '#e0b84c', '#c99a30')}
      {grad('g-hills', '#d98a58', '#bb6a3e', '#94492a')}
      {grad('g-mountains', '#a3a6a8', '#878b8e', '#6a6e72')}
      {grad('g-desert', '#f2e2b4', '#e2c98e', '#cfae6c')}
      {grad('g-goldrock', '#9c8a6a', '#7a6a4e', '#5a4c36')}
      {grad('g-fog', '#eef2f5', '#cfd8df', '#a9b6c1')}
      {grad('g-village', '#d8c08e', '#c2a26c', '#a4844f')}
      <linearGradient id="pine" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#3f8a45" />
        <stop offset="100%" stopColor="#1f4d24" />
      </linearGradient>
      <pattern id="furrows" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-28)">
        <rect width="9" height="4" fill="rgba(255,240,180,0.35)" />
        <line x1="0" y1="7" x2="9" y2="7" stroke="rgba(150,100,20,0.35)" strokeWidth="1.2" />
      </pattern>
      <radialGradient id="ocean" cx="50%" cy="45%" r="70%">
        <stop offset="0%" stopColor="#3f8fc4" />
        <stop offset="60%" stopColor="#2a6ea8" />
        <stop offset="100%" stopColor="#1b4f7e" />
      </radialGradient>
      <pattern id="waves" width="64" height="40" patternUnits="userSpaceOnUse">
        <path d="M4,12 q6,-5 12,0 t12,0" stroke="rgba(255,255,255,0.16)" strokeWidth="1.6" fill="none" />
        <path d="M36,32 q6,-5 12,0 t12,0" stroke="rgba(255,255,255,0.12)" strokeWidth="1.6" fill="none" />
      </pattern>
      <radialGradient id="token" cx="40%" cy="35%" r="70%">
        <stop offset="0%" stopColor="#fffaf0" />
        <stop offset="70%" stopColor="#f1e5c8" />
        <stop offset="100%" stopColor="#d9c79e" />
      </radialGradient>
      <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#a87a4a" />
        <stop offset="100%" stopColor="#6e4a26" />
      </linearGradient>
      <radialGradient id="stone" cx="35%" cy="30%" r="80%">
        <stop offset="0%" stopColor="#6d6f75" />
        <stop offset="100%" stopColor="#1e1f23" />
      </radialGradient>
      <radialGradient id="shallows" cx="50%" cy="50%" r="50%">
        <stop offset="70%" stopColor="rgba(120,205,220,0.55)" />
        <stop offset="100%" stopColor="rgba(120,205,220,0)" />
      </radialGradient>
      <filter id="piece-shadow" x="-40%" y="-40%" width="180%" height="180%">
        <feDropShadow dx="1.5" dy="2.5" stdDeviation="1.4" floodColor="#000" floodOpacity="0.45" />
      </filter>
      <filter id="soft-shadow" x="-40%" y="-40%" width="180%" height="180%">
        <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#000" floodOpacity="0.35" />
      </filter>
      <filter id="blur6">
        <feGaussianBlur stdDeviation="6" />
      </filter>
      <clipPath id="hexclip" clipPathUnits="userSpaceOnUse">
        <path d={HEX_PATH} />
      </clipPath>
      {Object.entries(TERRAIN_ART).map(([t, draw]) => (
        <g key={t} id={`t-${t}`}>
          {draw()}
        </g>
      ))}
    </defs>
  );
}

// ------------------------------------------------------------------ pieces

export function Settlement({ x, y, color, stroke }: { x: number; y: number; color: string; stroke: string }) {
  return (
    <g transform={`translate(${x},${y}) scale(1.2)`} filter="url(#piece-shadow)" stroke={stroke} strokeWidth={1.1} strokeLinejoin="round">
      <path d="M4,0 L12,-4 L12,8 L4,12 Z" fill={shade(color, -0.3)} />
      <path d="M-8,12 L-8,0 L-2,-8 L4,0 L4,12 Z" fill={color} />
      <path d="M-2,-8 L6,-12 L12,-4 L4,0 Z" fill={shade(color, 0.25)} />
      <rect x={-4} y={5} width={4} height={7} fill={shade(color, -0.45)} strokeWidth={0.6} />
    </g>
  );
}

export function City({ x, y, color, stroke }: { x: number; y: number; color: string; stroke: string }) {
  return (
    <g transform={`translate(${x},${y}) scale(1.15)`} filter="url(#piece-shadow)" stroke={stroke} strokeWidth={1.1} strokeLinejoin="round">
      {/* hall */}
      <path d="M8,0 L16,-4 L16,9 L8,13 Z" fill={shade(color, -0.3)} />
      <path d="M-4,13 L-4,0 L8,0 L8,13 Z" fill={color} />
      <path d="M-4,0 L4,-4 L16,-4 L8,0 Z" fill={shade(color, 0.25)} />
      {/* tower */}
      <path d="M-6,-14 L-1,-16 L-1,11 L-6,13 Z" fill={shade(color, -0.3)} />
      <path d="M-16,13 L-16,-14 L-6,-14 L-6,13 Z" fill={color} />
      <path d="M-16,-14 L-11,-24 L-6,-14 Z" fill={shade(color, 0.25)} />
      <path d="M-6,-14 L-11,-24 L-1,-16 Z" fill={shade(color, -0.15)} />
      <rect x={-13} y={-6} width={4} height={5} fill={shade(color, -0.5)} strokeWidth={0.6} />
      <rect x={0} y={5} width={4} height={8} fill={shade(color, -0.5)} strokeWidth={0.6} />
    </g>
  );
}

export function Road({ x1, y1, x2, y2, color, stroke }: { x1: number; y1: number; x2: number; y2: number; color: string; stroke: string }) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return (
    <g transform={`translate(${(x1 + x2) / 2},${(y1 + y2) / 2}) rotate(${angle})`} filter="url(#piece-shadow)">
      <rect x={-len / 2} y={-4.5} width={len} height={9} rx={2} fill={color} stroke={stroke} strokeWidth={1.2} />
      <rect x={-len / 2 + 2} y={-3.5} width={len - 4} height={3} rx={1.5} fill={shade(color, 0.3)} opacity={0.8} />
    </g>
  );
}

export function Ship({ color, stroke, warship }: { color: string; stroke: string; warship?: boolean }) {
  return (
    <g filter="url(#piece-shadow)" strokeLinejoin="round">
      <path d="M-20,2 L20,2 L14,11 L-14,11 Z" fill="url(#wood)" stroke="#3a2412" strokeWidth={1.2} />
      <path d="M-18,4 L18,4" stroke={color} strokeWidth={2.4} />
      {warship && [-9, 0, 9].map((cx) => <circle key={cx} cx={cx} cy={7.5} r={1.6} fill="#1b1b1b" />)}
      <line x1={-2} y1={2} x2={-2} y2={-22} stroke="#3a2412" strokeWidth={1.8} />
      <path d="M0,-20 Q14,-12 13,-2 L0,-2 Z" fill={color} stroke={stroke} strokeWidth={1} />
      <path d="M0,-20 Q7,-12 6,-2 L0,-2 Z" fill={shade(color, 0.25)} opacity={0.7} />
      {warship && <path d="M-2,-22 L-12,-19 L-2,-16 Z" fill="#1b1b1b" />}
    </g>
  );
}

export function RobberFigure({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x},${y})`} className="robber" aria-label="Robber" filter="url(#piece-shadow)">
      <path d="M-10,15 Q-12,-2 -6,-4 L6,-4 Q12,-2 10,15 Z" fill="url(#stone)" stroke="#111" strokeWidth={1} />
      <circle cx={0} cy={-10} r={7} fill="url(#stone)" stroke="#111" strokeWidth={1} />
      <ellipse cx={-2.5} cy={-12.5} rx={2.2} ry={1.4} fill="rgba(255,255,255,0.35)" />
    </g>
  );
}

export function PirateShip({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x},${y})`} className="pirate" aria-label="Pirate" filter="url(#piece-shadow)">
      <path d="M-26,4 L26,4 L18,17 L-18,17 Z" fill="#26201c" stroke="#000" strokeWidth={1.2} />
      {[-12, 0, 12].map((cx) => <circle key={cx} cx={cx} cy={10} r={2} fill="#c9a24a" />)}
      <line x1={0} y1={4} x2={0} y2={-30} stroke="#1a1410" strokeWidth={2.4} />
      <path d="M2,-28 Q22,-18 20,-4 L2,-4 Z" fill="#1d1d20" stroke="#000" strokeWidth={1} />
      <text x={11} y={-14} fontSize={10} textAnchor="middle" dominantBaseline="central" fill="#f4f1ea">☠</text>
    </g>
  );
}

// ------------------------------------------------------------------ resource icons

const ICONS: Record<Resource, ReactNode> = {
  brick: (
    <g stroke="#6e2c14" strokeWidth={0.8}>
      {[[2, 15], [9, 15], [16, 15], [5.5, 10], [12.5, 10], [9, 5]].map(([x, y], i) => (
        <rect key={i} x={x} y={y} width={6.6} height={4.4} rx={0.8} fill={i % 2 ? '#c2643a' : '#b0532d'} />
      ))}
    </g>
  ),
  lumber: (
    <g>
      <rect x={3} y={13} width={18} height={6} rx={3} fill="#8a5a2e" stroke="#4e3014" strokeWidth={0.8} />
      <rect x={3} y={7} width={18} height={6} rx={3} fill="#9a6a38" stroke="#4e3014" strokeWidth={0.8} />
      {[[4.5, 16], [4.5, 10]].map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={3} fill="#e6c48e" stroke="#4e3014" strokeWidth={0.8} />
          <circle cx={x} cy={y} r={1.3} fill="none" stroke="#b08850" strokeWidth={0.6} />
        </g>
      ))}
    </g>
  ),
  wool: (
    <g fill="#f7f4ec" stroke="#b9b09a" strokeWidth={0.8}>
      <circle cx={8} cy={13} r={4.5} />
      <circle cx={13} cy={10} r={5} />
      <circle cx={17} cy={14} r={4.2} />
      <circle cx={12} cy={16} r={4.5} />
      <path d="M10,12 q2,-2 4,0 M12,16 q2,-2 4,0" fill="none" stroke="#c9c0a8" />
    </g>
  ),
  grain: (
    <g>
      <path d="M8,21 L11,8 M12,21 L12,6 M16,21 L13,8" stroke="#a8781f" strokeWidth={1.3} />
      {[[10.5, 7], [12, 5], [13.5, 7]].map(([x, y], i) => (
        <ellipse key={i} cx={x} cy={y} rx={2} ry={3.6} fill="#efcb5c" stroke="#a8781f" strokeWidth={0.7} />
      ))}
      <path d="M8.5,15 L15.5,15" stroke="#7a4f10" strokeWidth={1.6} />
    </g>
  ),
  ore: (
    <g strokeLinejoin="round">
      <path d="M3,17 L7,8 L14,5 L21,10 L20,18 L10,20 Z" fill="#8a8f96" stroke="#3f4246" strokeWidth={0.9} />
      <path d="M7,8 L12,12 L14,5 M12,12 L20,18 M12,12 L10,20" fill="none" stroke="#5c6066" strokeWidth={0.8} />
      <path d="M7,8 L12,12 L3,17 Z" fill="#a7acb3" />
      <path d="M16,9 l1,-2 l1,2 l2,1 l-2,1 l-1,2 l-1,-2 l-2,-1 Z" fill="#e6f0ff" />
    </g>
  ),
};

/** A resource icon to place inside the board's SVG, centred on (x, y). */
export function ResGlyph({ r, x, y, size }: { r: Resource; x: number; y: number; size: number }) {
  return <g transform={`translate(${x - size / 2},${y - size / 2}) scale(${size / 24})`}>{ICONS[r]}</g>;
}

/** A drawn resource icon, sized like a line of text by default. */
export function ResIcon({ r, size = '1.2em', title }: { r: Resource; size?: number | string; title?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="res-icon" role="img" aria-label={title ?? r} style={{ verticalAlign: '-0.25em' }}>
      {title && <title>{title}</title>}
      {ICONS[r]}
    </svg>
  );
}
