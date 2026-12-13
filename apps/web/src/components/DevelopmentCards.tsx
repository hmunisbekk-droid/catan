import { useEffect, useRef } from 'react';
import type { DevCard, GameView } from '@hex/engine';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Rich } from '../i18n/Rich';

export const cardArt = (type: DevCard | 'back') => `/cards/${type}.webp`;

export function DevelopmentCards({ game, play }: { game: GameView; play: (type: DevCard) => void }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const vote = useStore(s => !!s.room?.vote);
  const interrupted = vote || game.phase === 'ended' || !!(game.me && (game.pendingDiscards[game.me] || game.pendingGold[game.me]));
  useEffect(() => {
    if (interrupted) dialog.current?.close();
  }, [interrupted]);
  const me = game.players.find(p => p.id === game.me);
  const hand = me?.devCards ?? [];
  const types = Object.keys(t.rules.devList) as DevCard[];
  const owned = types.filter(type => hand.some(d => d.type === type));
  const canPlay = game.turn.active === game.me && !game.turn.devPlayed &&
    (game.phase === 'roll' || game.phase === 'main') && !game.turn.freeRoads;

  return (
    <>
      <button className="deck" aria-label={`${t.hand.devCards} (${hand.length})`} aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        <span className="deck-fan">
          {(owned.length ? owned.slice(0, 3) : ['back'] as const).map(type =>
            <img key={type} src={cardArt(type)} alt="" />)}
        </span>
        <b>{hand.length}</b>
        <span>{t.hand.devCards}</span>
      </button>
      <dialog ref={dialog} className="deck-dialog" aria-labelledby="deck-title"
        onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
        <div>
          <header>
            <h2 id="deck-title">{t.hand.devCards} · {hand.length}</h2>
            <button aria-label={t.common.close} onClick={() => dialog.current?.close()}>✕</button>
          </header>
          <p>{hand.length ? t.rules.devNote : t.hand.noDev}</p>
          <div className="card-gallery">
            {[...owned, ...types.filter(type => !owned.includes(type))].map(type => {
              const cards = hand.filter(d => d.type === type);
              const fresh = !cards.some(d => d.boughtOnTurn < game.turn.number);
              const corsair = type === 'knight' && game.scenario.corsair;
              const noShip = corsair && !Object.values(game.ships).some(s => s.owner === game.me && !s.warship);
              return (
                <article key={type} className={cards.length ? 'owned' : ''}>
                  <img src={cardArt(type)} alt={t.dev[type]} />
                  <strong>×{cards.length}</strong>
                  <p><Rich text={corsair ? t.rules.armShip : t.rules.devList[type]} /></p>
                  {!!cards.length && (type === 'vp' ? <small>{t.hand.countsAuto}</small> :
                    <button className="primary" disabled={!canPlay || fresh || !!noShip}
                      title={fresh ? t.hand.boughtThisTurn : noShip ? t.errors.noWarship : ''}
                      onClick={() => { dialog.current?.close(); play(type); }}>
                      {fresh ? t.hand.nextTurn : t.hand.play}
                    </button>)}
                </article>
              );
            })}
          </div>
        </div>
      </dialog>
    </>
  );
}
