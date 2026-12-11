import { VoteDialog } from './VoteDialog';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { geometryFor, MODES, type GameView } from '@hex/engine';
import { useStore } from '../store';
import { BoardSvg, type Highlights } from './Board';

// The 3D board loads separately, so the flat board and the lobby don't wait for three.js.
const Board3D = lazy(() => import('./Board3D'));
import { Players } from './Players';
import { HandBar, type Tool } from './Hand';
import { SidePanel, useUnreadChat } from './Chat';
import { FxLayer } from './Fx';
import { Dialogs } from './Dialogs';
import { TradePanel } from './Trade';
import { Results } from './Results';
import { play, useGameSounds } from '../sound';

export function statusText(g: GameView, me: string | null): string {
  const name = (id: string) => g.players.find((p) => p.id === id)?.name ?? '?';
  const mine = g.turn.active === me;
  const who = mine ? 'You' : name(g.turn.active);
  switch (g.phase) {
    case 'setup': {
      const what = g.setup?.step === 'settlement' ? 'settlement' : g.mode === 'base' ? 'road' : 'road or ship';
      return mine ? `Place a ${what}` : `${who} is placing a ${what}`;
    }
    case 'roll':
      return g.turn.freeRoads ? `${who}: place ${g.turn.freeRoads} free road(s)` : mine ? 'Roll the dice' : `Waiting for ${who} to roll`;
    case 'discard':
      return `Discarding: ${Object.keys(g.pendingDiscards).map(name).join(', ')}`;
    case 'goldChoice':
      return `Choosing gold: ${Object.keys(g.pendingGold).map(name).join(', ')}`;
    case 'moveRobber':
      return mine ? `Move the ${g.legal?.robber.length ? 'robber' : 'pirate'}${g.legal?.robber.length && g.legal.pirate.length ? ' or the pirate' : ''}` : `${who} is moving the ${g.scenario.hasRobber ? 'robber' : 'pirate'}`;
    case 'steal':
      return mine ? 'Choose who to steal from' : `${who} is stealing`;
    case 'main':
      return g.turn.freeRoads ? `${who}: place ${g.turn.freeRoads} free road(s)` : mine ? 'Trade and build, then end your turn' : `${who}'s turn`;
    case 'ended':
      return g.winner ? `${name(g.winner)} wins!` : 'Game over — no winner';
  }
}

export function Game({ onExit }: { onExit: () => void }) {
  const { game, room, act, soundOn, toast, board3d } = useStore();
  const [tool, setTool] = useState<Tool>(null);
  const [selectedShip, setSelectedShip] = useState<string | null>(null);
  const [edgeChoice, setEdgeChoice] = useState<string | null>(null);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [sideTab, setSideTab] = useState<'log' | 'chat'>('log');
  const unread = useUnreadChat(sideOpen && sideTab === 'chat');
  const [now, setNow] = useState(Date.now());
  const g = game!;
  const me = g.me;
  const geo = useMemo(() => geometryFor(g), [g.id, g.board.rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const legal = g.legal;
  const myTurn = me !== null && g.turn.active === me;
  const free = g.turn.freeRoads > 0;

  useGameSounds(g);

  // Reset tool when the situation changes.
  useEffect(() => {
    setTool(null);
    setSelectedShip(null);
    setEdgeChoice(null);
  }, [g.turn.number, g.phase, g.setup?.index]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  // "Your turn" signal: title + sound.
  const waitingOnMe = !!me && (myTurn || g.pendingDiscards[me] !== undefined || g.pendingGold[me] !== undefined) && g.phase !== 'ended';
  const prevWaiting = useRef(false);
  useEffect(() => {
    document.title = waitingOnMe ? '● Your turn — Hex Settlers · Nastolki.uz' : 'Hex Settlers · Nastolki.uz';
    if (waitingOnMe && !prevWaiting.current && soundOn) setTimeout(() => play('turn'), 300);
    prevWaiting.current = waitingOnMe;
    return () => {
      document.title = 'Hex Settlers · Nastolki.uz';
    };
  }, [waitingOnMe, soundOn]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        setTool(null);
        setSelectedShip(null);
        setTradeOpen(false);
      }
      if (!myTurn) return;
      if (k === 'r' && g.phase === 'roll' && !free) act({ type: 'rollDice' });
      if (k === 'e' && g.phase === 'main') endTurn();
      if (k === 't' && g.phase === 'main') setTradeOpen((o) => !o);
      if (k === 'b' && g.phase === 'main') setTool((t) => (t === 'road' ? 'settlement' : t === 'settlement' ? 'city' : t === 'city' ? null : 'road'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function endTurn() {
    if (g.tradeOffers.some((o) => o.from === me) && !(await useStore.getState().ask('You have an open trade offer. End your turn anyway?'))) return;
    act({ type: 'endTurn' });
  }

  // What to highlight on the board.
  const highlights: Highlights = {};
  if (legal && myTurn) {
    if (g.phase === 'setup') {
      if (g.setup?.step === 'settlement') highlights.corners = legal.settlements;
      else highlights.edges = [...legal.roads, ...legal.ships.filter((e) => !legal.roads.includes(e))];
    } else if (g.phase === 'moveRobber') {
      highlights.hexes = [...legal.robber, ...legal.pirate];
    } else if (free) {
      highlights.edges = [...legal.roads, ...legal.ships.filter((e) => !legal.roads.includes(e))];
    } else if (g.phase === 'main') {
      if (tool === 'road') highlights.edges = legal.roads;
      if (tool === 'ship') highlights.edges = legal.ships;
      if (tool === 'settlement') highlights.corners = legal.settlements;
      if (tool === 'city') highlights.corners = legal.cities;
      if (tool === 'harbor') highlights.edges = legal.harborSpots;
      if (tool === 'moveShip') {
        highlights.ships = legal.movableShips;
        highlights.selectedShip = selectedShip;
        if (selectedShip) highlights.edges = legal.shipTargets[selectedShip] ?? [];
      }
    }
  }

  function onEdge(e: string) {
    if (!legal) return;
    if (tool === 'moveShip' && selectedShip) {
      act({ type: 'moveShip', from: selectedShip, to: e });
      setTool(null);
      setSelectedShip(null);
      return;
    }
    if (tool === 'harbor') {
      act({ type: 'placeHarbor', edge: e });
      setTool(null);
      return;
    }
    const road = legal.roads.includes(e);
    const ship = legal.ships.includes(e);
    const either = g.phase === 'setup' || free;
    if (either && road && ship) return setEdgeChoice(e);
    if (tool === 'ship' || (either && ship && !road)) act({ type: 'placeShip', edge: e });
    else act({ type: 'placeRoad', edge: e });
    if (!free) setTool(null);
  }

  function onCorner(c: string) {
    if (g.phase === 'setup' || tool === 'settlement') act({ type: 'placeSettlement', corner: c });
    else if (tool === 'city') act({ type: 'upgradeCity', corner: c });
    setTool(null);
  }

  const deadline = room?.deadline ?? null;
  const secondsLeft = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
  const modeName = MODES.find((m) => m.id === g.mode)?.name;

  return (
    <div className="game">
      <header className="topbar">
        <div className="row gap">
          <strong className="brand">Hex Settlers</strong>
          <span className="muted small hide-mobile">
            {modeName} · first to {g.vpTarget} VP · room {room?.code}
          </span>
        </div>
        <div className={`status ${waitingOnMe ? 'mine' : ''}`} role="status" aria-live="polite">
          {statusText(g, me)}
          {secondsLeft !== null && <span className={`timer ${secondsLeft <= 10 ? 'warn' : ''}`}>⏱ {secondsLeft}s</span>}
        </div>
        <div className="row gap">
          <SettingsMenu />
          <button className="show-mobile side-toggle" onClick={() => setSideOpen((o) => !o)} aria-label={`Log and chat${unread ? `, ${unread} unread` : ''}`}>
            <span aria-hidden>📜💬</span>
            {unread > 0 && <span className="badge-count">{unread}</span>}
          </button>
          <button onClick={onExit}>Leave</button>
        </div>
      </header>
      <Players game={g} />
      <div className="board-area">
        {!me && <div className="spectator-banner">Spectating — hands are hidden.</div>}
        {board3d ? (
          <Suspense fallback={<BoardSvg
          interactive
          hexes={g.board.hexes}
          harbors={g.board.harbors}
          geo={geo}
          game={g}
          highlights={highlights}
          onCorner={onCorner}
          onEdge={onEdge}
          onHex={(h) => act({ type: 'moveRobber', hex: h })}
          onShip={(s) => setSelectedShip(s)}
        />}>
            <Board3D
          interactive
          hexes={g.board.hexes}
          harbors={g.board.harbors}
          geo={geo}
          game={g}
          highlights={highlights}
          onCorner={onCorner}
          onEdge={onEdge}
          onHex={(h) => act({ type: 'moveRobber', hex: h })}
          onShip={(s) => setSelectedShip(s)}
        />
          </Suspense>
        ) : (
          <BoardSvg
          interactive
          hexes={g.board.hexes}
          harbors={g.board.harbors}
          geo={geo}
          game={g}
          highlights={highlights}
          onCorner={onCorner}
          onEdge={onEdge}
          onHex={(h) => act({ type: 'moveRobber', hex: h })}
          onShip={(s) => setSelectedShip(s)}
        />
        )}
        {edgeChoice && (
          <div className="floating-choice card">
            <span>Place a…</span>
            <button className="primary" onClick={() => (act({ type: 'placeRoad', edge: edgeChoice }), setEdgeChoice(null))}>
              Road
            </button>
            <button className="primary" onClick={() => (act({ type: 'placeShip', edge: edgeChoice }), setEdgeChoice(null))}>
              Ship
            </button>
            <button onClick={() => setEdgeChoice(null)}>Cancel</button>
          </div>
        )}
        {tool && (
          <div className="tool-hint">
            {tool === 'moveShip' ? (selectedShip ? 'Pick where the ship goes' : 'Pick a ship to move') : `Pick a spot for your ${tool}`} ·{' '}
            <button className="link" onClick={() => (setTool(null), setSelectedShip(null))}>
              cancel
            </button>
          </div>
        )}
        {free && myTurn && (
          <div className="tool-hint">
            Road Building: place {g.turn.freeRoads} more ·{' '}
            <button className="link" onClick={() => act({ type: 'skipFreeRoads' })}>
              skip
            </button>
          </div>
        )}
      </div>
      <HandBar game={g} tool={tool} setTool={(t) => (setTool(t), setSelectedShip(null))} onTrade={() => setTradeOpen(true)} onEndTurn={endTurn} />
      <FxLayer game={g} />
      <aside className={`side ${sideOpen ? 'open' : ''}`}>
        <SidePanel game={g} onClose={() => setSideOpen(false)} onTab={setSideTab} />
      </aside>
      {tradeOpen && <TradePanel game={g} onClose={() => setTradeOpen(false)} />}
      {!tradeOpen && me && g.tradeOffers.some((o) => o.to.includes(me) && !o.responses[me]) && (
        <button className="offer-ping primary" onClick={() => setTradeOpen(true)}>
          New trade offer — view
        </button>
      )}
      <Dialogs game={g} toast={toast} />
      {g.phase !== 'ended' && <VoteDialog game={g} now={now} />}
      {g.phase === 'ended' && <Results game={g} onExit={onExit} />}
    </div>
  );
}

function SettingsMenu() {
  const { soundOn, setSound, reduceMotion, setReduceMotion, board3d, setBoard3d } = useStore();
  const [open, setOpen] = useState(false);
  return (
    <div className="menu">
      <button aria-expanded={open} onClick={() => setOpen((o) => !o)} aria-label="Settings">
        ⚙
      </button>
      {open && (
        <div className="menu-pop card">
          <label>
            <input type="checkbox" checked={soundOn} onChange={(e) => setSound(e.target.checked)} /> Sound
          </label>
          <label>
            <input type="checkbox" checked={reduceMotion} onChange={(e) => setReduceMotion(e.target.checked)} /> Reduce motion
          </label>
          <label>
            <input type="checkbox" checked={board3d} onChange={(e) => setBoard3d(e.target.checked)} /> 3D board
          </label>
          <p className="muted small">Keys: R roll · E end turn · T trade · B build · Esc cancel</p>
        </div>
      )}
    </div>
  );
}
