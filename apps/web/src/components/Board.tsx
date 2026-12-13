import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { hexCenter, type Geometry, type Harbor, type Hex, type GameView, type ScenarioState } from '@hex/engine';
import { PIPS, PLAYER_COLOR, TERRAIN } from '../ui';
import { BoardDefs, City, PirateShip, ResGlyph, Road, RobberFigure, Settlement, Ship, TerrainImage, hasTerrainArt, iconUrl } from '../art';

const S = 60; // pixels per unit hex radius

export interface Highlights {
  corners?: string[];
  edges?: string[];
  hexes?: string[];
  /** Ships that can be picked up (move-ship tool). */
  ships?: string[];
  selectedShip?: string | null;
}

interface Props {
  hexes: Hex[];
  harbors: Harbor[];
  geo: Geometry;
  game?: GameView;
  /** Scenario pieces to draw without a game (lobby preview). */
  scenario?: ScenarioState;
  highlights?: Highlights;
  onCorner?: (id: string) => void;
  onEdge?: (id: string) => void;
  onHex?: (id: string) => void;
  onShip?: (id: string) => void;
  interactive?: boolean;
}

function hexPoints(q: number, r: number) {
  const c = hexCenter(q, r);
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 90);
    pts.push(`${(c.x + Math.cos(a)) * S},${(c.y + Math.sin(a)) * S}`);
  }
  return pts.join(' ');
}

const HEX_D = 'M0,-60 L51.96,-30 L51.96,30 L0,60 L-51.96,30 L-51.96,-30 Z';

function hashOf(id: string) {
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return n;
}

/** A harbor: a little sailing boat whose sail shows the trade rate. */
function HarborBoat({ x, y, type }: { x: number; y: number; type: Harbor['type'] }) {
  const any = type === 'any';
  return (
    <g transform={`translate(${x},${y + 6})`}>
      <ellipse cx={0} cy={13} rx={24} ry={4.5} fill="rgba(255,255,255,0.45)" />
      <g filter="url(#soft-shadow)">
        <path d="M-22,4 L22,4 L15,14 L-15,14 Z" fill="url(#wood)" stroke="#3a2412" strokeWidth={1.3} strokeLinejoin="round" />
        <line x1={-19} y1={8.5} x2={19} y2={8.5} stroke="rgba(40,22,8,0.55)" strokeWidth={1} />
        <line x1={0} y1={5} x2={0} y2={-30} stroke="#4a2f16" strokeWidth={2.2} strokeLinecap="round" />
        <path d="M0,-30 L9,-27 L0,-24 Z" fill="#c8402e" />
        <path d="M-16,-23 Q0,-19 16,-23 L16,0 Q0,4 -16,0 Z" fill="#f6ecd2" stroke="#8a6a3e" strokeWidth={1.1} strokeLinejoin="round" />
      </g>
      <text x={0} y={any ? -10.5 : -4.5} textAnchor="middle" dominantBaseline="central" className="harbor-rate">
        {any ? '3:1' : '2:1'}
      </text>
      {!any && <ResGlyph r={type} x={0} y={-15} size={12} />}
    </g>
  );
}

/** Small things floating in open water, so wide seas don't look empty. */
function SeaDecor({ x, y, kind, flip }: { x: number; y: number; kind: number; flip: boolean }) {
  const t = `translate(${x},${y}) scale(${flip ? -1.35 : 1.35},1.35)`;
  switch (kind) {
    case 0: // rocky islet with foam
      return (
        <g transform={t} className="sea-decor">
          <ellipse cx={0} cy={6} rx={22} ry={8} fill="rgba(255,255,255,0.35)" />
          <path d="M-16,6 L-10,-6 L-4,-2 L2,-12 L10,-3 L16,6 Z" fill="#7c766b" stroke="#4d4840" strokeWidth={1.2} />
          <path d="M-10,-6 L-4,-2 L2,-12 L-2,6 Z" fill="#9b958a" />
          <path d="M2,-12 L10,-3 L6,6 Z" fill="#5f5a51" />
        </g>
      );
    case 1: // gulls
      return (
        <g transform={t} className="sea-decor" fill="none" stroke="#f7f3ea" strokeWidth={2} strokeLinecap="round">
          <path d="M-14,-4 q5,-6 9,0 q4,-6 9,0" />
          <path d="M4,8 q4,-5 7,0 q3,-5 7,0" />
        </g>
      );
    case 2: // whale tail
      return (
        <g transform={t} className="sea-decor">
          <ellipse cx={0} cy={8} rx={18} ry={5} fill="rgba(255,255,255,0.35)" />
          <path d="M0,8 C-1,0 -2,-4 -12,-10 C-6,-12 -2,-8 0,-4 C2,-8 6,-12 12,-10 C2,-4 1,0 0,8 Z" fill="#2c4a63" stroke="#1b3043" strokeWidth={1} />
        </g>
      );
    default: // floating barrel
      return (
        <g transform={t} className="sea-decor">
          <ellipse cx={0} cy={5} rx={14} ry={4.5} fill="rgba(255,255,255,0.3)" />
          <rect x={-9} y={-6} width={18} height={11} rx={4} fill="#8a5a2b" stroke="#4a2f16" strokeWidth={1} />
          <line x1={-4} y1={-6} x2={-4} y2={5} stroke="#3b3b3b" strokeWidth={1.4} />
          <line x1={4} y1={-6} x2={4} y2={5} stroke="#3b3b3b" strokeWidth={1.4} />
        </g>
      );
  }
}

function hexLabel(h: Hex) {
  const t = TERRAIN[h.terrain].label;
  return h.number ? `${t} ${h.number}` : t;
}

export function BoardSvg({ hexes, harbors, geo, game, scenario: scenarioProp, highlights = {}, onCorner, onEdge, onHex, onShip, interactive }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  // The state only triggers re-renders; viewRef holds the current view.
  const [, setViewState] = useState({ k: 1, x: 0, y: 0 });
  // Dragging and pinching move the board by changing one transform directly, and React
  // re-renders the board only once the gesture pauses. Re-rendering hundreds of shapes on
  // every finger movement is what made the board lag on phones.
  const viewRef = useRef({ k: 1, x: 0, y: 0 });
  const layerRef = useRef<SVGGElement>(null);
  const commit = useRef<ReturnType<typeof setTimeout>>();
  type View = typeof viewRef.current;
  const setView = (next: View | ((v: View) => View), live = false) => {
    const v = typeof next === 'function' ? next(viewRef.current) : next;
    viewRef.current = v;
    if (!live) {
      clearTimeout(commit.current);
      return setViewState(v);
    }
    layerRef.current?.setAttribute('transform', `translate(${v.x},${v.y}) scale(${v.k})`);
    clearTimeout(commit.current);
    commit.current = setTimeout(() => setViewState(viewRef.current), 200);
  };
  useEffect(() => () => clearTimeout(commit.current), []);
  const drag = useRef<{ pointers: Map<number, { x: number; y: number }>; moved: boolean; dist: number }>({
    pointers: new Map(),
    moved: false,
    dist: 0,
  });

  const bounds = useMemo(() => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = (x: number, y: number, px: number, py = px) => {
      minX = Math.min(minX, x - px);
      maxX = Math.max(maxX, x + px);
      minY = Math.min(minY, y - py);
      maxY = Math.max(maxY, y + py);
    };
    // Fit the land with its beach, the harbor plaques and the pirate, not the whole ocean.
    const landHexes = hexes.filter((h) => h.terrain !== 'sea');
    if (!landHexes.length) for (const h of hexes) { const c = hexCenter(h.q, h.r); add(c.x, c.y, 1); }
    for (const h of landHexes) { const c = hexCenter(h.q, h.r); add(c.x, c.y, 1.15, 1.3); }
    const byId = new Map(hexes.map((h) => [h.id, h]));
    for (const hb of harbors) {
      const e = geo.edges[hb.edge];
      const sea = e?.hexes.map((id) => byId.get(id)).find((h) => h?.terrain === 'sea');
      if (!sea) continue;
      const sc = hexCenter(sea.q, sea.r);
      add(e.x + (sc.x - e.x) * 0.55, e.y + (sc.y - e.y) * 0.55, 0.45);
    }
    const pirate = game?.board.pirateHex ? byId.get(game.board.pirateHex) : undefined;
    if (pirate) { const c = hexCenter(pirate.q, pirate.r); add(c.x, c.y, 0.7); }
    // Include sea around the outermost harbors in both the viewBox and pointer math.
    const pad = 0.14;
    return { x: (minX - pad) * S, y: (minY - pad) * S, w: (maxX - minX + 2 * pad) * S, h: (maxY - minY + 2 * pad) * S };
  }, [hexes, harbors, geo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wheel zoom (desktop) — needs a non-passive listener.
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !interactive) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY, true);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  function toBoard(clientX: number, clientY: number) {
    const el = svgRef.current!;
    const r = el.getBoundingClientRect();
    const scale = Math.max(bounds.w / r.width, bounds.h / r.height);
    const ox = bounds.x + bounds.w / 2 - (r.width * scale) / 2;
    const oy = bounds.y + bounds.h / 2 - (r.height * scale) / 2;
    return { x: ox + (clientX - r.left) * scale, y: oy + (clientY - r.top) * scale, scale };
  }

  function zoomAt(f: number, cx: number, cy: number, live = false) {
    setView((v) => {
      const k = Math.min(4, Math.max(0.6, v.k * f));
      const p = toBoard(cx, cy);
      const real = k / v.k;
      return { k, x: p.x - (p.x - v.x) * real, y: p.y - (p.y - v.y) * real };
    }, live);
  }

  function zoomCenter(f: number) {
    const cx = bounds.x + bounds.w / 2;
    const cy = bounds.y + bounds.h / 2;
    setView((v) => {
      const k = Math.min(4, Math.max(0.6, v.k * f));
      const real = k / v.k;
      return { k, x: cx - (cx - v.x) * real, y: cy - (cy - v.y) * real };
    });
  }

  const pointerHandlers = interactive
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          drag.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          drag.current.moved = false;
          if (drag.current.pointers.size === 2) {
            const [a, b] = [...drag.current.pointers.values()];
            drag.current.dist = Math.hypot(a.x - b.x, a.y - b.y);
          }
        },
        onPointerMove: (e: React.PointerEvent) => {
          const d = drag.current;
          const prev = d.pointers.get(e.pointerId);
          if (!prev) return;
          const cur = { x: e.clientX, y: e.clientY };
          if (d.pointers.size === 1) {
            const dx = cur.x - prev.x;
            const dy = cur.y - prev.y;
            if (!d.moved && Math.hypot(dx, dy) < 4) return;
            if (!d.moved) (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
            d.moved = true;
            const { scale } = toBoard(0, 0);
            setView((v) => ({ ...v, x: v.x + dx * scale, y: v.y + dy * scale }), true);
          } else if (d.pointers.size === 2) {
            d.pointers.set(e.pointerId, cur);
            const [a, b] = [...d.pointers.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (d.dist) zoomAt(dist / d.dist, (a.x + b.x) / 2, (a.y + b.y) / 2, true);
            d.dist = dist;
            d.moved = true;
            return;
          }
          d.pointers.set(e.pointerId, cur);
        },
        onPointerUp: (e: React.PointerEvent) => {
          drag.current.pointers.delete(e.pointerId);
        },
        onPointerCancel: (e: React.PointerEvent) => {
          drag.current.pointers.delete(e.pointerId);
        },
        onClickCapture: (e: React.MouseEvent) => {
          if (drag.current.moved) {
            e.stopPropagation();
            drag.current.moved = false;
          }
        },
      }
    : {};

  const playerColor = (id: string) => {
    const p = game?.players.find((x) => x.id === id);
    return PLAYER_COLOR[p?.color ?? 'white'];
  };
  const roll = game?.turn.dice ? game.turn.dice[0] + game.turn.dice[1] : null;
  const hl = {
    corners: new Set(highlights.corners ?? []),
    edges: new Set(highlights.edges ?? []),
    hexes: new Set(highlights.hexes ?? []),
    ships: new Set(highlights.ships ?? []),
  };

  const cornerLabel = (id: string) => {
    const hs = geo.corners[id].hexes.map((h) => geo.hexes[h]).filter((h) => h.terrain !== 'sea');
    return `Corner between ${hs.map(hexLabel).join(', ') || 'sea'}`;
  };

  const edgeLabel = (id: string) => {
    const hs = geo.edges[id].hexes.map((h) => geo.hexes[h]);
    const land = hs.filter((h) => h.terrain !== 'sea');
    if (land.length === 2) return `Path between ${hexLabel(land[0])} and ${hexLabel(land[1])}`;
    const near = [...new Set(geo.edges[id].corners.flatMap((c) => geo.corners[c].hexes))]
      .map((h) => geo.hexes[h])
      .filter((h) => h.terrain !== 'sea' && !land.includes(h))
      .map(hexLabel);
    if (land.length === 1) return `Coast of ${hexLabel(land[0])}${near.length ? `, toward ${near.join(' and ')}` : ''}`;
    if (near.length) return `Sea path next to ${near.join(' and ')}`;
    return 'Open sea path';
  };

  const a11yClick = (fn: () => void) => ({
    role: 'button',
    tabIndex: 0,
    onClick: fn,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fn();
      }
    },
  });

  // Pieces that just appeared get a short drop-in animation. Known pieces are
  // recorded on the first render, so loading a game in progress animates nothing.
  const seen = useRef<{ game: string; keys: Set<string>; fresh: Map<string, number> } | null>(null);
  const now = Date.now();
  if (game && seen.current?.game !== game.id) seen.current = null;
  const pieceKeys: string[] = [];
  const drop = (key: string) => {
    pieceKeys.push(key);
    const st = seen.current;
    if (!st) return '';
    if (!st.keys.has(key) && !st.fresh.has(key)) st.fresh.set(key, now + 900);
    const until = st.fresh.get(key);
    return until && until > now ? 'drop' : '';
  };
  useEffect(() => {
    if (!game) return;
    const st = seen.current ?? { game: game.id, keys: new Set<string>(), fresh: new Map<string, number>() };
    st.keys = new Set(pieceKeys);
    for (const [k, t] of st.fresh) if (t < Date.now()) st.fresh.delete(k);
    seen.current = st;
  });

  const layers: ReactNode[] = [];

  // Coastline: shallow water and a sandy beach under every land hex.
  const land = hexes.filter((h) => h.terrain !== 'sea');
  for (const h of land) {
    const c = hexCenter(h.q, h.r);
    layers.push(<circle key={`sh${h.id}`} cx={c.x * S} cy={c.y * S} r={S * 1.25} fill="url(#shallows)" />);
  }
  // Surf, then wet sand, then a dry sandy beach: each a slightly smaller ring around the land.
  const ring = (scale: number, rot: number) =>
    land.map((h) => {
      const c = hexCenter(h.q, h.r);
      return <path key={h.id} d={HEX_D} transform={`translate(${c.x * S},${c.y * S}) rotate(${rot}) scale(${scale})`} />;
    });
  layers.push(
    <g key="coast" className="coast">
      <g fill="rgba(255,255,255,0.6)" filter="url(#blur4)">{ring(1.22, 30)}</g>
      <g fill="#c9ad78">{ring(1.17, 30)}</g>
      <g fill="url(#sand)">{ring(1.135, 0)}</g>
    </g>,
  );

  // Hexes
  for (const h of hexes) {
    const c = hexCenter(h.q, h.r);
    const t = TERRAIN[h.terrain];
    const lit = roll !== null && h.number === roll && game?.phase !== 'setup';
    const clickable = hl.hexes.has(h.id);
    const sea = h.terrain === 'sea';
    layers.push(
      <g
        key={`h${h.id}`}
        data-id={h.id}
        className={`hex ${h.terrain} ${clickable ? 'target' : ''} ${lit ? 'lit' : ''}`}
        aria-label={hexLabel(h)}
        {...(clickable && onHex ? a11yClick(() => onHex(h.id)) : {})}
      >
        {!sea && hasTerrainArt(h.terrain) && (
          <g transform={`translate(${c.x * S},${c.y * S})`} clipPath="url(#hexclip)">
            <TerrainImage terrain={h.terrain} tileKey={h.id} />
          </g>
        )}
        <polygon
          points={hexPoints(h.q, h.r)}
          fill={sea ? 'transparent' : hasTerrainArt(h.terrain) ? 'none' : t.fill}
          stroke={sea ? 'none' : 'rgba(70,45,20,0.45)'}
          strokeWidth={1.5}
        />
        {lit && <polygon points={hexPoints(h.q, h.r)} className="lit-glow" />}
        {h.number && <NumberToken x={c.x * S} y={(c.y + 0.08) * S} n={h.number} />}
      </g>,
    );
  }

  // Decorations on some open-sea hexes (not under harbors or the pirate).
  const harborSeas = new Set(harbors.flatMap((hb) => geo.edges[hb.edge]?.hexes ?? []));
  for (const h of hexes) {
    if (h.terrain !== 'sea' || harborSeas.has(h.id) || h.id === game?.board.pirateHex) continue;
    const n = hashOf(h.id + 'decor');
    if (n % 7 > 1) continue;
    const c = hexCenter(h.q, h.r);
    const ox = ((n >> 4) % 30) - 15, oy = ((n >> 9) % 24) - 12;
    layers.push(<SeaDecor key={`d${h.id}`} x={c.x * S + ox} y={c.y * S + oy} kind={(n >> 14) % 4} flip={!!((n >> 18) & 1)} />);
  }

  // Harbors: two wooden piers to a plaque out at sea.
  for (const hb of harbors) {
    const e = geo.edges[hb.edge];
    const sea = e.hexes.map((id) => geo.hexes[id]).find((h) => h.terrain === 'sea');
    const sc = sea ? hexCenter(sea.q, sea.r) : { x: e.x * 1.3, y: e.y * 1.3 };
    const px = (e.x + (sc.x - e.x) * 0.55) * S;
    const py = (e.y + (sc.y - e.y) * 0.55) * S;
    const [a, b] = e.corners.map((cid) => geo.corners[cid]);
    const pier = (cx: number, cy: number) => {
      const x1 = cx * S + (px - cx * S) * 0.12, y1 = cy * S + (py - cy * S) * 0.12;
      const x2 = cx * S + (px - cx * S) * 0.7, y2 = cy * S + (py - cy * S) * 0.7;
      return (
        <g>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#4a2f16" strokeWidth={6} strokeLinecap="round" />
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#a37a4a" strokeWidth={3.5} strokeLinecap="round" strokeDasharray="3 1.2" />
        </g>
      );
    };
    layers.push(
      <g key={`p${hb.edge}`} className="harbor" aria-label={`Harbor ${hb.type === 'any' ? '3:1' : `2:1 ${hb.type}`}`}>
        {pier(a.x, a.y)}
        {pier(b.x, b.y)}
        <HarborBoat x={px} y={py} type={hb.type} />
      </g>,
    );
  }

  // Scenario pieces
  const sc = game?.scenario ?? scenarioProp;
  if (sc) {
    if (sc.corsair?.active) {
      for (const id of sc.corsair.path) {
        const h = geo.hexes[id];
        if (!h) continue;
        const c = hexCenter(h.q, h.r);
        layers.push(<circle key={`pp${id}`} cx={c.x * S} cy={c.y * S} r={4} className="fleet-path" />);
      }
    }
    for (const [hex, v] of Object.entries(sc.villages)) {
      const h = geo.hexes[hex];
      const c = hexCenter(h.q, h.r);
      layers.push(
        <g key={`v${hex}`} className="badge" aria-label={`Village with ${v.cloth} cloth, trading with ${v.relations.length} player(s)`}>
          <rect x={(c.x - 0.45) * S} y={(c.y - 0.82) * S} width={0.9 * S} height={26} rx={13} />
          <image href={iconUrl('cloth')} x={(c.x - 0.38) * S} y={(c.y - 0.82) * S + 3} width={20} height={20} />
          <text x={(c.x + 0.08) * S} y={(c.y - 0.82) * S + 13} textAnchor="middle" dominantBaseline="central">{v.cloth}</text>
          {v.relations.map((pid, i) => (
            <circle key={pid} cx={(c.x - 0.45 + i * 0.2) * S} cy={(c.y + 0.62) * S} r={6} fill={playerColorOf(game, pid).fill} stroke="#222" />
          ))}
        </g>,
      );
    }
    for (const [eid, item] of Object.entries(sc.seaItems)) {
      const e = geo.edges[eid];
      const label = item.kind === 'vp' ? 'VP token' : item.kind === 'dev' ? 'Development card' : `Harbor ${item.harbor === 'any' ? '3:1' : `2:1 ${item.harbor}`}`;
      const icon = item.kind === 'harbor' && item.harbor === 'any' ? '3:1' : '';
      const pic = item.kind === 'vp' ? 'star' : item.kind === 'dev' ? 'dev' : null;
      layers.push(
        <g key={`i${eid}`} className={`sea-item ${item.kind}`} aria-label={`Floating ${label}`}>
          <title>{label}</title>
          <circle cx={e.x * S} cy={e.y * S} r={17} filter="url(#soft-shadow)" />
          {icon && <text x={e.x * S} y={e.y * S + 1} textAnchor="middle" dominantBaseline="central">{icon}</text>}
          {pic && <image href={iconUrl(pic)} x={e.x * S - 13} y={e.y * S - 13} width={26} height={26} />}
          {item.kind === 'harbor' && item.harbor !== 'any' && <ResGlyph r={item.harbor} x={e.x * S} y={e.y * S} size={22} />}
          {item.kind === 'harbor' && <text x={e.x * S + 12} y={e.y * S - 12} className="sea-item-tag" textAnchor="middle" dominantBaseline="central">⚓</text>}
        </g>,
      );
    }
    const markers: [string[], string, string][] = [[sc.markers.wall, '🧱', 'Wall marker'], [sc.markers.bridge, '🌉', 'Bridge marker'], [sc.markers.noSetup, '✖', 'No set-up here']];
    for (const [ids, icon, label] of markers)
      for (const cid of ids) {
        const c = geo.corners[cid];
        if (!c || game?.buildings[cid]) continue;
        layers.push(
          <g key={`m${cid}`} className="marker" aria-label={label}>
            <circle cx={c.x * S} cy={c.y * S} r={11} />
            <text x={c.x * S} y={c.y * S} textAnchor="middle" dominantBaseline="central">{icon}</text>
          </g>,
        );
      }
    for (const f of sc.corsair?.fortresses ?? []) {
      if (f.captured) continue;
      const c = geo.corners[f.corner];
      const b = geo.corners[f.beachhead];
      const pc = playerColorOf(game, f.owner);
      layers.push(
        <g key={`f${f.corner}`} className="fortress" aria-label={`Corsair stronghold with ${f.lairs} lairs`}>
          <circle cx={b.x * S} cy={b.y * S} r={7} fill="none" stroke={pc.fill} strokeWidth={3} strokeDasharray="3 3" />
          <path d={`M${c.x * S - 14},${c.y * S + 10} v-18 h6 v5 h5 v-5 h6 v5 h5 v-5 h6 v18 Z`} fill="#3a2a22" stroke={pc.fill} strokeWidth={3} />
          <text x={c.x * S} y={c.y * S + 2} textAnchor="middle" dominantBaseline="central" className="lairs">{f.lairs}</text>
        </g>,
      );
    }
  }

  if (game) {
    // Robber & pirate
    if (game.board.robberHex) {
      const h = geo.hexes[game.board.robberHex];
      const c = hexCenter(h.q, h.r);
      layers.push(<g key={`robber${game.board.robberHex}`} className={drop(`robber${game.board.robberHex}`)}><RobberFigure x={(c.x + 0.42) * S} y={(c.y + 0.1) * S} /></g>);
    }
    if (game.board.pirateHex && geo.hexes[game.board.pirateHex]) {
      const h = geo.hexes[game.board.pirateHex];
      const c = hexCenter(h.q, h.r);
      layers.push(<g key={`pirate${game.board.pirateHex}`} className={drop(`pirate${game.board.pirateHex}`)}><PirateShip x={c.x * S} y={c.y * S} /></g>);
    }
    // Roads
    for (const [eid, owner] of Object.entries(game.roads)) {
      const [a, b] = geo.edges[eid].corners.map((c) => geo.corners[c]);
      const pc = playerColor(owner);
      const sx = a.x + (b.x - a.x) * 0.15, sy = a.y + (b.y - a.y) * 0.15;
      const ex = a.x + (b.x - a.x) * 0.85, ey = a.y + (b.y - a.y) * 0.85;
      layers.push(
        <g key={`r${eid}`} className={`road ${drop(`r${eid}`)}`}>
          <Road x1={sx * S} y1={sy * S} x2={ex * S} y2={ey * S} color={pc.fill} stroke={pc.stroke} />
        </g>,
      );
    }
    // Ships
    for (const [eid, sh] of Object.entries(game.ships)) {
      const e = geo.edges[eid];
      const [a, b] = e.corners.map((c) => geo.corners[c]);
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const pc = playerColor(sh.owner);
      const pick = hl.ships.has(eid);
      const sel = highlights.selectedShip === eid;
      layers.push(
        <g
          key={`s${eid}`}
          className={`ship ${pick ? 'target' : ''} ${sel ? 'selected' : ''}`}
          transform={`translate(${e.x * S},${e.y * S}) rotate(${angle > 90 || angle < -90 ? angle + 180 : angle})`}
          aria-label={sh.warship ? 'Warship' : 'Ship'}
          {...(pick && onShip ? a11yClick(() => onShip(eid)) : {})}
        >
          {(pick || sel) && <ellipse cx={0} cy={4} rx={26} ry={14} className="ship-ring" />}
          <g className={drop(`s${eid}${sh.warship ? 'w' : ''}`)}>
            <Ship color={pc.fill} stroke={pc.stroke} warship={sh.warship} />
          </g>
        </g>,
      );
    }
    // Buildings
    for (const [cid, b] of Object.entries(game.buildings)) {
      const c = geo.corners[cid];
      const pc = playerColor(b.owner);
      const x = c.x * S, y = c.y * S;
      const target = hl.corners.has(cid);
      layers.push(
        <g
          key={`b${cid}`}
          className={`building ${target ? 'target' : ''}`}
          aria-label={`${b.type} — ${cornerLabel(cid)}`}
          {...(target && onCorner ? a11yClick(() => onCorner(cid)) : {})}
        >
          <g key={b.type} className={drop(`b${cid}${b.type}`)}>
            {b.type === 'settlement' ? <Settlement x={x} y={y} color={pc.fill} stroke={pc.stroke} /> : <City x={x} y={y} color={pc.fill} stroke={pc.stroke} />}
          </g>
          {target && <circle cx={x} cy={y} r={20} className="pulse" />}
        </g>,
      );
    }
  }

  // Edge targets
  for (const eid of hl.edges) {
    const [a, b] = geo.edges[eid].corners.map((c) => geo.corners[c]);
    layers.push(
      <g key={`te${eid}`} data-id={eid} className="edge-target" aria-label={edgeLabel(eid)} {...(onEdge ? a11yClick(() => onEdge(eid)) : {})}>
        <line x1={a.x * S} y1={a.y * S} x2={b.x * S} y2={b.y * S} className="hit" />
        <line x1={(a.x * 0.8 + b.x * 0.2) * S} y1={(a.y * 0.8 + b.y * 0.2) * S} x2={(a.x * 0.2 + b.x * 0.8) * S} y2={(a.y * 0.2 + b.y * 0.8) * S} className="glow" />
      </g>,
    );
  }
  // Corner targets (empty corners only; settlements → cities are drawn on the building)
  for (const cid of hl.corners) {
    if (game?.buildings[cid]) continue;
    const c = geo.corners[cid];
    layers.push(
      <g key={`tc${cid}`} className="corner-target" aria-label={cornerLabel(cid)} {...(onCorner ? a11yClick(() => onCorner(cid)) : {})}>
        <circle cx={c.x * S} cy={c.y * S} r={16} className="hit" />
        <circle cx={c.x * S} cy={c.y * S} r={7} className="dot" />
      </g>,
    );
  }

  // A game update during a drag must not snap the board back to where the drag began.
  const live = viewRef.current;
  const r = bounds;
  const vb = `${r.x} ${r.y} ${r.w} ${r.h}`;
  return (
    <div className="board-wrap">
      <svg ref={svgRef} viewBox={vb} className="board" preserveAspectRatio="xMidYMid meet" {...pointerHandlers}>
        <BoardDefs />
        <g ref={layerRef} transform={`translate(${live.x},${live.y}) scale(${live.k})`}>
          {layers}
        </g>
      </svg>
      {interactive && (
        <div className="zoom-controls">
          <button aria-label="Zoom in" onClick={() => zoomCenter(1.25)}>
            +
          </button>
          <button aria-label="Zoom out" onClick={() => zoomCenter(1 / 1.25)}>
            −
          </button>
          <button aria-label="Fit board" onClick={() => setView({ k: 1, x: 0, y: 0 })}>
            ⤢
          </button>
        </div>
      )}
    </div>
  );
}

function playerColorOf(game: GameView | undefined, id: string) {
  const p = game?.players.find((x) => x.id === id);
  return PLAYER_COLOR[p?.color ?? 'white'];
}

function NumberToken({ x, y, n }: { x: number; y: number; n: number }) {
  const red = n === 6 || n === 8;
  const pips = PIPS[n] ?? 0;
  return (
    <g className="token">
      <circle cx={x} cy={y} r={18} fill="url(#token)" stroke="#8a7650" strokeWidth={1.2} filter="url(#soft-shadow)" />
      <circle cx={x} cy={y} r={15} fill="none" stroke="rgba(138,118,80,0.35)" strokeWidth={0.8} />
      <text x={x} y={y - 2.5} textAnchor="middle" dominantBaseline="central" className={`token-num ${red ? 'red' : ''}`}>
        {n}
      </text>
      {Array.from({ length: pips }, (_, i) => (
        <circle key={i} cx={x + (i - (pips - 1) / 2) * 4.2} cy={y + 10.5} r={1.5} fill={red ? '#b3241f' : '#3a2f20'} />
      ))}
    </g>
  );
}
