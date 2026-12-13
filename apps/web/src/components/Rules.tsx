import { useEffect } from 'react';
import { navigate } from '../nav';
import { HEX_PATH as GAME_PATH } from '../site';
import { COST_LIST, TERRAIN } from '../ui';
import { useT } from '../i18n';
import { cardArt } from './DevelopmentCards';
import { Rich } from '../i18n/Rich';
import { LangSwitch } from './LangSwitch';
import { BoardDefs, HEX_PATH, ResIcon, TerrainImage, hasTerrainArt } from '../art';
import { MODES, RESOURCES, PRODUCES, WONDERS, type DevCard, type Hand, type WonderId } from '@hex/engine';

const costText = (c: Partial<Hand>) => (
  <span className="res-list">
    {RESOURCES.flatMap((r) => Array.from({ length: c[r] ?? 0 }, (_, i) => <ResIcon key={r + i} r={r} size={20} title={r} />))}
  </span>
);

/** A small hex tile drawn with the board's own terrain art. */
function TerrainTile({ t }: { t: keyof typeof TERRAIN }) {
  return (
    <svg viewBox="-62 -62 124 124" className="terrain-tile" aria-hidden="true">
      {hasTerrainArt(t) ? (
        <g clipPath="url(#hexclip)">
          <TerrainImage terrain={t} />
        </g>
      ) : (
        <path d={HEX_PATH} fill={t === 'sea' ? 'url(#ocean)' : TERRAIN[t].fill} />
      )}
      <path d={HEX_PATH} fill="none" stroke="rgba(70,45,20,0.5)" strokeWidth={3} />
    </svg>
  );
}

export function Rules() {
  const t = useT();
  const r = t.rules;
  useEffect(() => {
    document.title = `${r.title} · Nastolki.uz`;
  }, [r]);
  const costs = [COST_LIST.road, COST_LIST.ship, COST_LIST.settlement, COST_LIST.city, COST_LIST.devCard];
  const vps = ['0 VP', '0 VP', '1 VP', '2 VP', '?'];
  return (
    <main className="rules">
      <div className="topline spread">
        <button onClick={() => navigate(GAME_PATH)}>{r.back}</button>
        <LangSwitch />
      </div>
      <h1>{r.title}</h1>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <BoardDefs />
      </svg>

      <section className="card">
        <h2>{r.goal}</h2>
        <p>
          <Rich text={r.goalText} />
        </p>
      </section>

      <section className="card">
        <h2>{r.terrain}</h2>
        <ul className="terrain-list">
          {(Object.keys(TERRAIN) as (keyof typeof TERRAIN)[]).map((k) => {
            const res = PRODUCES[k];
            return (
              <li key={k} className={res ? 'yields' : 'barren'}>
                <div className="terrain-art">
                  <TerrainTile t={k} />
                  {(res || k === 'gold') && (
                    <>
                      <svg className="terrain-arrow" viewBox="0 0 40 40" aria-hidden="true">
                        <path d="M6 8 C 24 4, 34 14, 32 30" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
                        <path d="M24 26 L32 34 L37 23" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span className={`mini-card${res ? '' : ' gold'}`}>
                        {res ? <ResIcon r={res} size={30} /> : <span className="any-res">?</span>}
                      </span>
                    </>
                  )}
                </div>
                <b>{t.terrain[k]}</b>
                <span>{res ? r.produces(res) : k === 'gold' ? r.producesAny : r.producesNothing}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card">
        <h2>{r.costs}</h2>
        <table className="score">
          <tbody>
            {r.costRows.map((label, i) => (
              <tr key={label}><td>{label}</td><td>{costText(costs[i])}</td><td>{vps[i].replace('VP', t.common.vp)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">{r.pieces}</p>
      </section>

      <section className="card">
        <h2>{r.setup}</h2>
        <p>{r.setupText}</p>
        <p>
          <Rich text={r.distance} />
        </p>
      </section>

      <section className="card">
        <h2>{r.turn}</h2>
        <ol>
          {r.turnSteps.map((x) => (
            <li key={x}><Rich text={x} /></li>
          ))}
        </ol>
      </section>

      <section className="card">
        <h2>{r.devTitle}</h2>
        <ul className="card-guide">
          {(Object.keys(r.devList) as DevCard[]).map(type => (
            <li key={type}><img src={cardArt(type)} alt="" /><span><Rich text={r.devList[type]} /></span></li>
          ))}
        </ul>
        <p className="small muted">{r.devNote}</p>
      </section>

      <section className="card">
        <h2>{r.seasTitle}</h2>
        <ul>
          {r.seasList.map((x) => (
            <li key={x}><Rich text={x} /></li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>{r.scenarios}</h2>
        <p className="small muted">{r.scenariosNote}</p>
        {MODES.filter((m) => m.id !== 'base' && m.id !== 'seas').map((m) => (
          <div key={m.id}>
            <h3>
              {t.modes[m.id].name} <small className="muted">· {m.vpTarget} {t.common.vp}</small>
            </h3>
            <ul>
              {t.modes[m.id].rules.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            {m.id === 'wonders' && (
              <table className="small">
                <tbody>
                  {(Object.keys(WONDERS) as WonderId[]).map((w) => (
                    <tr key={w}>
                      <td><b>{t.wonders[w].name}</b></td>
                      <td>{t.wonders[w].requirement}</td>
                      <td>{r.start} {costText(WONDERS[w].start)}</td>
                      <td>{r.eachLevel} {costText(WONDERS[w].level)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </section>
    </main>
  );
}
