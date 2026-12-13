import { useEffect } from 'react';
import { navigate } from '../nav';
import { BRAND, GAMES } from '../site';
import { useT } from '../i18n';
import { LangSwitch } from './LangSwitch';

const paths = {
  players: 'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M8.5 3a4 4 0 1 0 .01 0 M16 4a4 4 0 0 1 0 7.5 M18 14a5 5 0 0 1 4 5v2',
  bot: 'M12 7V3m-1 0h2 M6 7h12q3 0 3 3v7q0 3-3 3H6q-3 0-3-3v-7q0-3 3-3 M8 12v2m8-2v2M1 12v3m22-3v3',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17m6-14v17',
  play: 'M6 3l14 9-14 9Z',
  rules: 'M12 6Q7 3 2 4v15q5-1 10 2 5-3 10-2V4Q17 3 12 6v15',
};

function Glyph({ name }: { name: keyof typeof paths }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden fill={name === 'play' ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d={paths[name]} /></svg>;
}

function open(e: React.MouseEvent<HTMLAnchorElement>) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(e.currentTarget.pathname);
}

export function Portal() {
  const t = useT();
  useEffect(() => {
    document.title = `${BRAND.name} — ${t.brand.tagline}`;
  }, [t]);

  return (
    <main className="portal">
      <header className="portal-head">
        <h1><svg viewBox="0 0 44 46" aria-hidden>
          <path fill="#ffe29a" d="M2 11 22 0l20 11-20 11Z"/>
          <path fill="#ffbe4c" d="M1 13l20 11v22L1 35Z"/>
          <path fill="#e18a24" d="M43 13 23 24v22l20-11Z"/>
          <g fill="#102136"><ellipse cx="22" cy="11" rx="4" ry="2.5"/>
            <circle cx="7" cy="23" r="2.5"/><circle cx="15" cy="35" r="2.5"/>
            <circle cx="38" cy="22" r="2.4"/><circle cx="33" cy="29" r="2.4"/><circle cx="28" cy="36" r="2.4"/>
          </g>
        </svg><span>Nastolki<b>.uz</b></span></h1>
        <p>{t.brand.tagline}</p>
        <LangSwitch />
      </header>
      <section aria-labelledby="games-title">
        <h2 id="games-title">{t.portal.games}</h2>
        {GAMES.map(g => {
          const text = g.text(t);
          return (
            <article key={g.id} className="game-card">
              <a href={g.path} onClick={open} aria-label={t.portal.playGame(g.name)} tabIndex={-1} className="game-cover">
                <img src={g.cover} alt="" />
              </a>
              <div className="game-copy">
                <h3>{g.name}</h3>
                <div className="game-facts">
                  {text.facts.map((f,i) => <span key={f}><Glyph name={i === 0 ? 'players' : i === 1 ? 'bot' : 'map'} />{f}</span>)}
                </div>
                <p>{text.blurb}</p>
                <div className="game-links">
                  <a href={g.path} onClick={open}><Glyph name="play" />{t.portal.play}</a>
                  <a href={g.rules} onClick={open}><Glyph name="rules" />{t.portal.howToPlay}</a>
                </div>
              </div>
            </article>
          );
        })}
        <aside className="soon" aria-label={t.portal.soonLabel}>
          <div><h3>{t.portal.soonTitle}</h3><p>{t.portal.soonText}</p></div>
          <img src="/pieces.webp" alt="" />
        </aside>
      </section>
      <footer>© {new Date().getFullYear()} {BRAND.name}</footer>
    </main>
  );
}
