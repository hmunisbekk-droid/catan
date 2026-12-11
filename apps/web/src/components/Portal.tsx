// Nastolki.uz: the site's front page, a shelf of board games to play online.
// Each game lives under its own address (for now only Hex Settlers, at /hex-settlers).
import { useEffect, useMemo } from 'react';
import { buildGeometry, generateScenario } from '@hex/engine';
import { navigate } from '../nav';
import { BoardSvg } from './Board';
import { BRAND, GAMES } from '../site';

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
  useEffect(() => {
    document.title = `${BRAND.name} — ${BRAND.tagline}`;
  }, []);
  const open = (path: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    navigate(path);
  };

  return (
    <main className="portal">
      <header className="portal-head">
        <img src="/icon.svg" alt="" className="portal-logo" />
        <div>
          <h1>{BRAND.name}</h1>
          <p>{BRAND.tagline}</p>
        </div>
      </header>

      <section aria-labelledby="games-title">
        <h2 id="games-title" className="portal-section">Games</h2>
        <ul className="game-shelf">
          {GAMES.map((g) => (
            <li key={g.id} className="game-card card">
              <a href={g.path} onClick={open(g.path)} className="game-card-art" aria-label={`Play ${g.name}`} tabIndex={-1}>
                <BoardSvg hexes={board.hexes} harbors={board.harbors} geo={board.geo} />
              </a>
              <div className="game-card-body">
                <h3>{g.name}</h3>
                <p>{g.blurb}</p>
                <p className="game-facts">
                  {g.facts.map((f) => (
                    <span key={f}>{f}</span>
                  ))}
                </p>
                <div className="row gap">
                  <a className="button primary" href={g.path} onClick={open(g.path)}>
                    Play
                  </a>
                  <a className="button" href={g.rules} onClick={open(g.rules)}>
                    How to play
                  </a>
                </div>
              </div>
            </li>
          ))}
          <li className="game-card card soon" aria-label="More games coming soon">
            <div className="game-card-body">
              <h3>More games soon</h3>
              <p>New board games are on the way. Everything you play here runs in the browser: no download, no account, free.</p>
            </div>
          </li>
        </ul>
      </section>

      <footer className="portal-foot">© {new Date().getFullYear()} {BRAND.name}</footer>
    </main>
  );
}
