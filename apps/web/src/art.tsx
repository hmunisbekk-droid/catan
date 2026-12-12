/**
 * Art for the board and cards: painted terrain tiles (public/tiles, made by
 * src/tiles/paint.ts) and original vector pieces, drawn around (0,0) for a
 * pointy-top hex of radius 60 (the board's unit).
 */
import type { Resource } from '@hex/engine';

// ------------------------------------------------------------------ colors

export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)),
  );
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

export const HEX_PATH = 'M0,-60 L51.96,-30 L51.96,30 L0,60 L-51.96,30 L-51.96,-30 Z';

// ------------------------------------------------------------------ terrain

/** Terrains with a painted tile in public/tiles (see src/tiles/paint.ts). */
const TILE_ART = new Set(['hills', 'forest', 'pasture', 'fields', 'mountains', 'desert', 'gold', 'fog', 'village']);

export function hasTerrainArt(terrain: string) {
  return TILE_ART.has(terrain);
}

/** Bump when the tile pictures change, so browsers fetch the new ones. */
const TILE_VERSION = 2;

/** The painted tile for a terrain; `key` picks one of its two variants. */
export const tileUrl = (terrain: string, key = '') => {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `/tiles/${terrain}-${h % 2}.webp?v=${TILE_VERSION}`;
};

/** Border colour of each terrain, so the kind of land reads at a glance. */
export const TERRAIN_EDGE: Record<string, string> = {
  hills: '#8b4a26', forest: '#245a24', pasture: '#86c440', fields: '#e2b22c', mountains: '#6f7178',
  desert: '#d8bd84', gold: '#d9a521', fog: '#aab6bf', village: '#a7844f',
};

/** A painted terrain tile drawn around (0,0) at the board's hex size (clip it to the hex). */
export function TerrainImage({ terrain, tileKey = '' }: { terrain: string; tileKey?: string }) {
  return (
    <>
      <image href={tileUrl(terrain, tileKey)} x={-51.96} y={-60} width={103.92} height={120} preserveAspectRatio="none" />
      {/* Drawn twice as wide as it shows: the hex clip keeps only the inner half. */}
      <path d={HEX_PATH} fill="none" stroke={TERRAIN_EDGE[terrain]} strokeWidth={9} />
      <path d={HEX_PATH} transform="scale(0.925)" fill="none" stroke="rgba(0,0,0,0.25)" strokeWidth={1} />
    </>
  );
}

// ------------------------------------------------------------------ defs

/** Gradients, patterns, filters and terrain art the board refers to by id. */
export function BoardDefs() {
  return (
    <defs>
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
      <pattern id="sand" width="64" height="64" patternUnits="userSpaceOnUse">
        <image href="/tiles/sand.webp" width="64" height="64" />
      </pattern>
      <filter id="blur4">
        <feGaussianBlur stdDeviation="4" />
      </filter>
      <filter id="blur6">
        <feGaussianBlur stdDeviation="6" />
      </filter>
      <clipPath id="hexclip" clipPathUnits="userSpaceOnUse">
        <path d={HEX_PATH} />
      </clipPath>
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

/** The 3D-rendered icons in public/icons (made by `npm run icons`). */
export type IconName =
  | Resource
  | 'road' | 'settlement' | 'city' | 'ship' | 'pirate' | 'robber'
  | 'dice' | 'cards' | 'dev' | 'knight' | 'trophy' | 'medal' | 'coins'
  | 'hourglass' | 'cloth' | 'star' | 'anchor' | 'compass' | 'column';

export const iconUrl = (name: IconName) => `/icons/${name}.webp`;

/** A rendered 3D icon, sized like a line of text by default. */
export function Icon({ name, size = '1.3em', title, className = '' }: { name: IconName; size?: number | string; title?: string; className?: string }) {
  return (
    <img
      src={iconUrl(name)}
      width={typeof size === 'number' ? size : undefined}
      height={typeof size === 'number' ? size : undefined}
      style={typeof size === 'number' ? undefined : { width: size, height: size }}
      className={`icon3d ${className}`}
      alt={title ?? ''}
      title={title}
      aria-hidden={title ? undefined : true}
      draggable={false}
    />
  );
}

/** A resource icon to place inside the board's SVG, centred on (x, y). */
export function ResGlyph({ r, x, y, size }: { r: Resource; x: number; y: number; size: number }) {
  return <image href={iconUrl(r)} x={x - size / 2} y={y - size / 2} width={size} height={size} />;
}

/** A resource icon, sized like a line of text by default. */
export function ResIcon({ r, size = '1.3em', title }: { r: Resource; size?: number | string; title?: string }) {
  return <Icon name={r} size={size} title={title ?? r} className={`res-icon res-${r}`} />;
}

