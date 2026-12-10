import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { hexCenter, type Geometry, type Harbor, type Hex, type GameView, type ScenarioState } from '@hex/engine';
import { PIPS, PLAYER_COLOR, RES_ICON, TERRAIN } from '../ui';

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

function hexLabel(h: Hex) {
  const t = TERRAIN[h.terrain].label;
  return h.number ? `${t} ${h.number}` : t;
}

export function BoardSvg({ hexes, harbors, geo, game, scenario: scenarioProp, highlights = {}, onCorner, onEdge, onHex, onShip, interactive }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const drag = useRef<{ pointers: Map<number, { x: number; y: number }>; moved: boolean; dist: number }>({
    pointers: new Map(),
    moved: false,
    dist: 0,
  });

  const bounds = useMemo(() => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const h of hexes) {
      const c = hexCenter(h.q, h.r);
      minX = Math.min(minX, c.x - 1);
      maxX = Math.max(maxX, c.x + 1);
      minY = Math.min(minY, c.y - 1.1);
      maxY = Math.max(maxY, c.y + 1.1);
    }
    return { x: minX * S, y: minY * S, w: (maxX - minX) * S, h: (maxY - minY) * S };
  }, [hexes]);

  // Wheel zoom (desktop) — needs a non-passive listener.
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !interactive) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY);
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

  function zoomAt(f: number, cx: number, cy: number) {
    setView((v) => {
      const k = Math.min(4, Math.max(0.6, v.k * f));
      const p = toBoard(cx, cy);
      const real = k / v.k;
      return { k, x: p.x - (p.x - v.x) * real, y: p.y - (p.y - v.y) * real };
    });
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
            setView((v) => ({ ...v, x: v.x + dx * scale, y: v.y + dy * scale }));
          } else if (d.pointers.size === 2) {
            d.pointers.set(e.pointerId, cur);
            const [a, b] = [...d.pointers.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (d.dist) zoomAt(dist / d.dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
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

  const layers: ReactNode[] = [];

  // Hexes
  for (const h of hexes) {
    const c = hexCenter(h.q, h.r);
    const t = TERRAIN[h.terrain];
    const lit = roll !== null && h.number === roll && game?.phase !== 'setup';
    const clickable = hl.hexes.has(h.id);
    layers.push(
      <g
        key={`h${h.id}`}
        data-id={h.id}
        className={`hex ${h.terrain} ${clickable ? 'target' : ''} ${lit ? 'lit' : ''}`}
        aria-label={hexLabel(h)}
        {...(clickable && onHex ? a11yClick(() => onHex(h.id)) : {})}
      >
        <polygon points={hexPoints(h.q, h.r)} fill={h.terrain === 'gold' ? 'url(#gold-grad)' : t.fill} stroke={h.terrain === 'sea' ? '#2f6aa6' : '#f5ecd6'} strokeWidth={h.terrain === 'sea' ? 1 : 3} />
        {h.terrain === 'sea' && <SeaWaves x={c.x * S} y={c.y * S} />}
        {t.icon && (
          <text x={c.x * S} y={(c.y - 0.45) * S} className="hex-icon" textAnchor="middle" dominantBaseline="central">
            {t.icon}
          </text>
        )}
        {h.number && <NumberToken x={c.x * S} y={(c.y + 0.12) * S} n={h.number} />}
      </g>,
    );
  }

  // Harbors
  for (const hb of harbors) {
    const e = geo.edges[hb.edge];
    const sea = e.hexes.map((id) => geo.hexes[id]).find((h) => h.terrain === 'sea');
    const sc = sea ? hexCenter(sea.q, sea.r) : { x: e.x * 1.3, y: e.y * 1.3 };
    const px = (e.x + (sc.x - e.x) * 0.55) * S;
    const py = (e.y + (sc.y - e.y) * 0.55) * S;
    const [a, b] = e.corners.map((cid) => geo.corners[cid]);
    layers.push(
      <g key={`p${hb.edge}`} className="harbor" aria-label={`Harbor ${hb.type === 'any' ? '3:1' : `2:1 ${hb.type}`}`}>
        <line x1={a.x * S} y1={a.y * S} x2={px} y2={py} />
        <line x1={b.x * S} y1={b.y * S} x2={px} y2={py} />
        <circle cx={px} cy={py} r={17} />
        <text x={px} y={py - 3} textAnchor="middle" dominantBaseline="central" className="harbor-rate">
          {hb.type === 'any' ? '3:1' : '2:1'}
        </text>
        {hb.type !== 'any' && (
          <text x={px} y={py + 9} textAnchor="middle" dominantBaseline="central" className="harbor-res">
            {RES_ICON[hb.type]}
          </text>
        )}
        {hb.type === 'any' && (
          <text x={px} y={py + 9} textAnchor="middle" dominantBaseline="central" className="harbor-res">
            ?
          </text>
        )}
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
          <text x={c.x * S} y={(c.y - 0.82) * S + 13} textAnchor="middle" dominantBaseline="central">🧵 {v.cloth}</text>
          {v.relations.map((pid, i) => (
            <circle key={pid} cx={(c.x - 0.45 + i * 0.2) * S} cy={(c.y + 0.62) * S} r={6} fill={playerColorOf(game, pid).fill} stroke="#222" />
          ))}
        </g>,
      );
    }
    for (const [eid, item] of Object.entries(sc.seaItems)) {
      const e = geo.edges[eid];
      const label = item.kind === 'vp' ? 'VP token' : item.kind === 'dev' ? 'Development card' : `Harbor ${item.harbor === 'any' ? '3:1' : `2:1 ${item.harbor}`}`;
      const icon = item.kind === 'vp' ? '⭐' : item.kind === 'dev' ? '📜' : item.harbor === 'any' ? '3:1' : RES_ICON[item.harbor];
      layers.push(
        <g key={`i${eid}`} className={`sea-item ${item.kind}`} aria-label={`Floating ${label}`}>
          <title>{label}</title>
          <circle cx={e.x * S} cy={e.y * S} r={17} />
          <text x={e.x * S} y={e.y * S + 1} textAnchor="middle" dominantBaseline="central">{icon}</text>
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
      layers.push(<Robber key="robber" x={(c.x + 0.42) * S} y={(c.y + 0.1) * S} />);
    }
    if (game.board.pirateHex && geo.hexes[game.board.pirateHex]) {
      const h = geo.hexes[game.board.pirateHex];
      const c = hexCenter(h.q, h.r);
      layers.push(<Pirate key="pirate" x={c.x * S} y={c.y * S} />);
    }
    // Roads
    for (const [eid, owner] of Object.entries(game.roads)) {
      const [a, b] = geo.edges[eid].corners.map((c) => geo.corners[c]);
      const pc = playerColor(owner);
      const sx = a.x + (b.x - a.x) * 0.15, sy = a.y + (b.y - a.y) * 0.15;
      const ex = a.x + (b.x - a.x) * 0.85, ey = a.y + (b.y - a.y) * 0.85;
      layers.push(
        <g key={`r${eid}`} className="road">
          <line x1={sx * S} y1={sy * S} x2={ex * S} y2={ey * S} stroke={pc.stroke} strokeWidth={12} strokeLinecap="round" />
          <line x1={sx * S} y1={sy * S} x2={ex * S} y2={ey * S} stroke={pc.fill} strokeWidth={8} strokeLinecap="round" />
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
          <path d="M-18,2 L18,2 L12,10 L-12,10 Z" fill={pc.fill} stroke={pc.stroke} strokeWidth={2} />
          {sh.warship && <path d="M-12,10 L-8,14 L8,14 L12,10" fill="#222" stroke={pc.stroke} strokeWidth={1.5} />}
          <path d="M-2,0 L-2,-18 L12,-2 Z" fill="#fffaf0" stroke={pc.stroke} strokeWidth={1.5} />
          <line x1={-2} y1={2} x2={-2} y2={-18} stroke={pc.stroke} strokeWidth={2} />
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
          {b.type === 'settlement' ? (
            <path d={`M${x - 11},${y + 9} L${x - 11},${y - 3} L${x},${y - 13} L${x + 11},${y - 3} L${x + 11},${y + 9} Z`} fill={pc.fill} stroke={pc.stroke} strokeWidth={2.5} />
          ) : (
            <path
              d={`M${x - 16},${y + 11} L${x - 16},${y - 4} L${x - 8},${y - 12} L${x},${y - 4} L${x},${y - 1} L${x + 16},${y - 1} L${x + 16},${y + 11} Z`}
              fill={pc.fill}
              stroke={pc.stroke}
              strokeWidth={2.5}
            />
          )}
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
        <circle cx={c.x * S} cy={c.y * S} r={9} className="dot" />
      </g>,
    );
  }

  const r = bounds;
  const vb = `${r.x} ${r.y} ${r.w} ${r.h}`;
  return (
    <div className="board-wrap">
      <svg ref={svgRef} viewBox={vb} className="board" preserveAspectRatio="xMidYMid meet" {...pointerHandlers}>
        <defs>
          <radialGradient id="gold-grad" cx="50%" cy="40%" r="65%">
            <stop offset="0%" stopColor="#fff6b0" />
            <stop offset="45%" stopColor="#f2c230" />
            <stop offset="100%" stopColor="#b07d00" />
          </radialGradient>
          <radialGradient id="fog-grad" cx="50%" cy="50%" r="70%">
            <stop offset="0%" stopColor="#eef2f5" />
            <stop offset="100%" stopColor="#9eabb7" />
          </radialGradient>
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>{layers}</g>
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
      <circle cx={x} cy={y} r={19} fill="#f8f1e0" stroke="#7a6a48" strokeWidth={1.5} />
      <text x={x} y={y - 3} textAnchor="middle" dominantBaseline="central" className={`token-num ${red ? 'red' : ''}`}>
        {n}
      </text>
      {Array.from({ length: pips }, (_, i) => (
        <circle key={i} cx={x + (i - (pips - 1) / 2) * 4.5} cy={y + 11} r={1.6} fill={red ? '#c0262d' : '#333'} />
      ))}
    </g>
  );
}

function SeaWaves({ x, y }: { x: number; y: number }) {
  return (
    <path
      d={`M${x - 18},${y - 6} q6,-5 12,0 t12,0 t12,0 M${x - 12},${y + 10} q6,-5 12,0 t12,0`}
      fill="none"
      stroke="rgba(255,255,255,0.25)"
      strokeWidth={2}
    />
  );
}

function Robber({ x, y }: { x: number; y: number }) {
  return (
    <g className="robber" aria-label="Robber">
      <ellipse cx={x} cy={y + 14} rx={11} ry={4} fill="rgba(0,0,0,0.3)" />
      <path d={`M${x - 9},${y + 14} Q${x - 10},${y - 2} ${x},${y - 4} Q${x + 10},${y - 2} ${x + 9},${y + 14} Z`} fill="#2b2b2e" stroke="#111" />
      <circle cx={x} cy={y - 10} r={7} fill="#2b2b2e" stroke="#111" />
    </g>
  );
}

function Pirate({ x, y }: { x: number; y: number }) {
  return (
    <g className="pirate" aria-label="Pirate">
      <path d={`M${x - 24},${y + 4} L${x + 24},${y + 4} L${x + 16},${y + 16} L${x - 16},${y + 16} Z`} fill="#1d1d20" stroke="#000" />
      <line x1={x} y1={y + 4} x2={x} y2={y - 26} stroke="#000" strokeWidth={2.5} />
      <path d={`M${x},${y - 24} L${x + 18},${y - 18} L${x},${y - 10} Z`} fill="#111" />
      <text x={x + 7} y={y - 17} fontSize={8} textAnchor="middle" dominantBaseline="central" fill="#fff">
        ☠
      </text>
    </g>
  );
}
