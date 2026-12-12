// Nastolki.uz: the site's front page, a shelf of board games to play online.
// Each game lives under its own address (for now only Hex Settlers, at /hex-settlers).
import { useEffect, useMemo } from 'react';
import { buildGeometry, generateScenario } from '@hex/engine';
import { navigate } from '../nav';
import { BoardSvg } from './Board';
import { BRAND, GAMES } from '../site';
import { useT } from '../i18n';
import { LangSwitch } from './LangSwitch';

/** A fixed example island for the game's card, the same on every visit. */
function useSampleBoard() {
  return useMemo(() => {
    let x = 20240601;
    const rng = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const m = generateScenario('base', 4, 'random', rng);
    return { hexes: m.hexes, harbors: m.harbors, geo: buildGeometry(m.hexes) };
  }, []);
}

export function Portal() {
  const board = useSampleBoard();
  const t = useT();
  useEffect(() => {
    document.title = `${BRAND.name} — ${t.brand.tagline}`;
  }, [t]);
  const open = (path: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    navigate(path);
  };

  return (
    <main className="portal">
      <div className="topline">
        <LangSwitch />
      </div>
      <header className="portal-head">
        <img src="/icon.svg" alt="" className="portal-logo" />
        <div>
          <h1>{BRAND.name}</h1>
          <p>{t.brand.tagline}</p>
        </div>
      </header>

      <section aria-labelledby="games-title">
        <h2 id="games-title" className="portal-section">{t.portal.games}</h2>
        <ul className="game-shelf">
          {GAMES.map((g) => {
            const text = g.text(t);
            return (
            <li key={g.id} className="game-card card">
              <a href={g.path} onClick={open(g.path)} className="game-card-art" aria-label={t.portal.playGame(g.name)} tabIndex={-1}>
                <BoardSvg hexes={board.hexes} harbors={board.harbors} geo={board.geo} />
              </a>
              <div className="game-card-body">
                <h3>{g.name}</h3>
                <p>{text.blurb}</p>
                <p className="game-facts">
                  {text.facts.map((f) => (
                    <span key={f}>{f}</span>
                  ))}
                </p>
                <div className="row gap">
                  <a className="button primary" href={g.path} onClick={open(g.path)}>
                    {t.portal.play}
                  </a>
                  <a className="button" href={g.rules} onClick={open(g.rules)}>
                    {t.portal.howToPlay}
                  </a>
                </div>
              </div>
            </li>
            );
          })}
          <li className="game-card card soon" aria-label={t.portal.soonLabel}>
            <div className="game-card-body">
              <h3>{t.portal.soonTitle}</h3>
              <p>{t.portal.soonText}</p>
            </div>
          </li>
        </ul>
      </section>

      <footer className="portal-foot">© {new Date().getFullYear()} {BRAND.name}</footer>
    </main>
  );
}
