import { useEffect, useState } from 'react';
import { RESOURCES, WONDERS, WONDER_LEVELS, type DevCard, type GameView, type Hand, type WonderId } from '@hex/engine';
import { useStore } from '../store';
import { COST_LIST } from '../ui';
import { tNow, useT } from '../i18n';
import { Icon, ResIcon, tileUrl } from '../art';

export type Tool = 'road' | 'ship' | 'settlement' | 'city' | 'moveShip' | 'harbor' | null;

const terrain = { brick: 'hills', lumber: 'forest', wool: 'pasture', ore: 'mountains', grain: 'fields' };

const afford = (h: Hand, cost: Partial<Hand>) => RESOURCES.every((r) => h[r] >= (cost[r] ?? 0));

function Cost({ cost }: { cost: Partial<Hand> }) {
  return (
    <span className="cost">
      {RESOURCES.flatMap((r) => Array.from({ length: cost[r] ?? 0 }, (_, i) => <ResIcon key={r + i} r={r} size={16} title={tNow().res[r]} />))}
    </span>
  );
}

const DIE_PIPS: Record<number, number[][]> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [0, 2], [2, 0], [2, 2]],
  5: [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]],
  6: [[0, 0], [0, 2], [1, 0], [1, 2], [2, 0], [2, 2]],
};

function Die({ n: final, rolling }: { n: number; rolling: boolean }) {
  const [face, setFace] = useState(final);
  useEffect(() => {
    if (!rolling) return setFace(final);
    const t = setInterval(() => setFace(1 + Math.floor(Math.random() * 6)), 70);
    return () => clearInterval(t);
  }, [rolling, final]);
  const n = rolling ? face : final;
  return (
    <svg viewBox="0 0 30 30" className={`die ${rolling ? 'rolling' : ''}`} aria-label={tNow().hand.die(n)}>
      <defs>
        <radialGradient id="die-face" cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#fffdf7" />
          <stop offset="100%" stopColor="#e6dcc4" />
        </radialGradient>
      </defs>
      <rect x="1.5" y="2.5" width="27" height="27" rx="6" fill="#b9a982" />
      <rect x="1" y="1" width="27" height="27" rx="6" fill="url(#die-face)" stroke="#8a7650" strokeWidth="1" />
      {DIE_PIPS[n].map(([r, c], i) => (
        <g key={i}>
          <circle cx={6.5 + c * 8} cy={6.5 + r * 8} r="2.6" fill="#2a2018" />
          <circle cx={6 + c * 8} cy={6 + r * 8} r="0.8" fill="rgba(255,255,255,0.35)" />
        </g>
      ))}
    </svg>
  );
}

export function HandBar({
  game: g,
  tool,
  setTool,
  onTrade,
  onEndTurn,
}: {
  game: GameView;
  tool: Tool;
  setTool: (t: Tool) => void;
  onTrade: () => void;
  onEndTurn: () => void;
}) {
  const { act, reduceMotion } = useStore();
  const t = useT();
  const RES_LABEL = t.res;
  const [rolling, setRolling] = useState(false);
  const [gain, setGain] = useState<Partial<Hand> | null>(null);
  const me = g.players.find((p) => p.id === g.me);
  const myTurn = !!me && g.turn.active === me.id;
  const main = myTurn && g.phase === 'main' && !g.turn.freeRoads;
  const dice = g.turn.dice;
  const diceKey = dice ? `${g.turn.number}-${dice.join()}` : '';

  useEffect(() => {
    if (!diceKey || reduceMotion) {
      setRolling(false);
      return;
    }
    setRolling(true);
    const t = setTimeout(() => setRolling(false), 650);
    return () => clearTimeout(t);
  }, [diceKey, reduceMotion]);

  const lp = g.lastProduction;
  useEffect(() => {
    if (!lp || !me) return;
    const mine = lp.gains[me.id];
    if (!mine) return;
    setGain(mine);
  }, [lp?.n, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A quick turn change clears lastProduction before the badge finishes.
  // Keep its timer tied to the displayed gain so it still expires.
  useEffect(() => {
    if (!gain) return;
    const t = setTimeout(() => setGain(null), 1800);
    return () => clearTimeout(t);
  }, [gain]);

  if (!me) {
    return (
      <footer className="handbar">
        <div className="dice">{dice && <><Die n={dice[0]} rolling={false} /><Die n={dice[1]} rolling={false} /></>}</div>
      </footer>
    );
  }
  const hand = me.hand!;
  const legal = g.legal;
  const left = me.piecesLeft;
  const seas = g.mode !== 'base';
  const sc = g.scenario;
  const myWonder = (Object.keys(sc.wonders) as WonderId[]).find((w) => sc.wonders[w]?.owner === me.id);

  const build: { tool: Exclude<Tool, null | 'moveShip' | 'harbor'>; label: string; cost: Partial<Hand>; ok: boolean }[] = [
    { tool: 'road', label: t.hand.pieces.road, cost: COST_LIST.road, ok: left.roads > 0 && !!legal?.roads.length },
    ...(seas ? [{ tool: 'ship' as const, label: t.hand.pieces.ship, cost: COST_LIST.ship, ok: left.ships > 0 && !!legal?.ships.length }] : []),
    { tool: 'settlement', label: t.hand.pieces.settlement, cost: COST_LIST.settlement, ok: left.settlements > 0 && !!legal?.settlements.length },
    { tool: 'city', label: t.hand.pieces.city, cost: COST_LIST.city, ok: left.cities > 0 && !!legal?.cities.length },
  ];

  const devCounts = new Map<DevCard, { total: number; playable: number }>();
  for (const d of me.devCards ?? []) {
    const e = devCounts.get(d.type) ?? { total: 0, playable: 0 };
    e.total++;
    if (d.boughtOnTurn < g.turn.number) e.playable++;
    devCounts.set(d.type, e);
  }
  const canPlayDev = myTurn && !g.turn.devPlayed && (g.phase === 'roll' || g.phase === 'main') && !g.turn.freeRoads;

  function playDev(card: DevCard) {
    if (card === 'yearOfPlenty' || card === 'monopoly') {
      window.dispatchEvent(new CustomEvent('hex:dev', { detail: card }));
      return;
    }
    if (card === 'knight' || card === 'roadBuilding') act({ type: 'playDevCard', card });
  }

  return (
    <footer className="handbar">
      <div className="hand" aria-label={t.hand.resources}>
        {RESOURCES.map((r) => (
          <div key={r} data-res={r} className={`rcard ${hand[r] ? '' : 'zero'} ${gain?.[r] && !reduceMotion ? 'bump' : ''}`} title={RES_LABEL[r]}>
            <span className="rcard-art" style={{ backgroundImage: `url(${tileUrl(terrain[r])})` }}>
              <ResIcon r={r} size={46} title={RES_LABEL[r]} />
            </span>
            <span className="rcount">{hand[r]}</span>
            <span className="rname">{RES_LABEL[r]}</span>
            {gain?.[r] ? <span className={`gain ${reduceMotion ? '' : 'float'}`}>+{gain[r]}</span> : null}
          </div>
        ))}
      </div>

      <div className="devcards" aria-label={t.hand.devCards}>
        {[...devCounts.entries()].map(([type, c]) => (
          <div key={type} className="devcard">
            <div className="devname">
              {t.dev[type]} ×{c.total}
            </div>
            {type === 'vp' ? (
              <small className="muted">{t.hand.countsAuto}</small>
            ) : (
              <button disabled={!canPlayDev || c.playable === 0} onClick={() => playDev(type)} title={c.playable === 0 ? t.hand.boughtThisTurn : ''}>
                {c.playable === 0 ? t.hand.nextTurn : t.hand.play}
              </button>
            )}
          </div>
        ))}
      </div>

      <div className={seas ? 'build sailing' : 'build'} aria-label={t.hand.build}>
        {build.map((b) => (
          <button
            key={b.tool}
            aria-label={t.hand.buildThing(b.label)}
            aria-pressed={tool === b.tool}
            className={`build-btn ${tool === b.tool ? 'selected' : ''}`}
            disabled={!main || !b.ok || !afford(hand, b.cost)}
            onClick={() => setTool(tool === b.tool ? null : b.tool)}
          >
            <span><Icon name={b.tool} size={22} className="build-icon" /> {b.label}</span>
            <Cost cost={b.cost} />
          </button>
        ))}
        <button className="build-btn" aria-label={t.hand.buyDev(g.devDeckCount)} disabled={!main || !g.devDeckCount || !afford(hand, COST_LIST.devCard)} onClick={() => act({ type: 'buyDevCard' })}>
          <span><Icon name="dev" size={22} className="build-icon" /> {t.hand.devCard(g.devDeckCount)}</span>
          <Cost cost={COST_LIST.devCard} />
        </button>
        {seas && (
          <button
            className={`build-btn ${tool === 'moveShip' ? 'selected' : ''}`}
            disabled={!main || g.turn.shipMoved || !legal?.movableShips.length}
            onClick={() => setTool(tool === 'moveShip' ? null : 'moveShip')}
          >
            <span><Icon name="ship" size={22} className="build-icon" /> {t.hand.moveShip}</span>
            <small>{g.turn.shipMoved ? t.hand.used : t.hand.perTurn}</small>
          </button>
        )}
      </div>

      {g.phase !== 'setup' && (me.heldHarbors.length > 0 || Object.keys(sc.wonders).length > 0 || sc.corsair) && (
        <div className="build scenario-actions" aria-label={t.hand.scenarioActions}>
          {me.heldHarbors.length > 0 && (
            <button className={`build-btn ${tool === 'harbor' ? 'selected' : ''}`} disabled={!main || !legal?.harborSpots.length} onClick={() => setTool(tool === 'harbor' ? null : 'harbor')}>
              <span>{t.hand.placeHarbor}</span>
              <small>{me.heldHarbors[0] === 'any' ? '3:1' : <>2:1 <ResIcon r={me.heldHarbors[0]} size={14} /></>}{legal?.harborSpots.length ? '' : t.hand.noSpotYet}</small>
            </button>
          )}
          {!myWonder &&
            (Object.keys(sc.wonders) as WonderId[]).filter((w) => !sc.wonders[w]?.owner).map((w) => (
              <button key={w} className="build-btn" title={t.wonders[w].requirement} disabled={!main || !legal?.claimableWonders.includes(w) || !afford(hand, WONDERS[w].start)} onClick={() => act({ type: 'claimWonder', wonder: w })}>
                <span>{t.hand.claim(t.wonders[w].name)}</span>
                <Cost cost={WONDERS[w].start} />
              </button>
            ))}
          {myWonder && (
            <button className="build-btn" disabled={!main || !legal?.canBuildWonder || !afford(hand, WONDERS[myWonder].level)} onClick={() => act({ type: 'buildWonder' })}>
              <span>
                {t.hand.wonderLevel(t.wonders[myWonder].name, Math.min(WONDER_LEVELS, sc.wonders[myWonder]!.level + 1), WONDER_LEVELS)}
              </span>
              <Cost cost={WONDERS[myWonder].level} />
            </button>
          )}
          {sc.corsair && (
            <button className="build-btn" disabled={!main || !legal?.canAttackFortress} title={t.hand.endsTurn} onClick={async () => {
              if (await useStore.getState().ask(t.hand.attackAsk)) act({ type: 'attackFortress' });
            }}>
              <span>{t.hand.attack}</span>
              <small>{t.hand.endsTurnShort}</small>
            </button>
          )}
        </div>
      )}

      <div className="turn-actions">
        <div className="dice">
          {dice ? (
            <>
              <Die n={dice[0]} rolling={rolling} />
              <Die n={dice[1]} rolling={rolling} />
            </>
          ) : (
            <Icon name="dice" size={48} />
          )}
        </div>
        {myTurn && g.phase === 'roll' && !g.turn.freeRoads ? (
          <button className="primary big" onClick={() => act({ type: 'rollDice' })}>
            {t.hand.rollDice}
          </button>
        ) : (
          <>
            <button disabled={!main} onClick={onTrade}>
              {t.hand.trade}
            </button>
            <button className="primary" disabled={!main} onClick={onEndTurn}>
              {t.hand.endTurn}
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
