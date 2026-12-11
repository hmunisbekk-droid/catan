import { Icon } from '../art';
import { WONDERS, WONDER_LEVELS, type GameView, type WonderId } from '@hex/engine';
import { useStore } from '../store';
import { PLAYER_COLOR } from '../ui';

// One shared empty list: a new [] per call makes the store think it changed, forever.
const NO_SEATS: never[] = [];

export function Players({ game }: { game: GameView }) {
  const seats = useStore((s) => s.room?.seats ?? NO_SEATS);
  const label = game.mode === 'base' ? 'Road' : 'Route';
  const sc = game.scenario;
  return (
    <section className="players" aria-label="Players">
      {game.players.map((p) => {
        const c = PLAYER_COLOR[p.color];
        const active = game.turn.active === p.id && game.phase !== 'ended';
        const seat = seats.find((s) => s.id === p.id);
        const online = seat?.connected ?? true;
        const waiting = game.pendingDiscards[p.id] !== undefined || game.pendingGold[p.id] !== undefined;
        return (
          <div key={p.id} data-pid={p.id} className={`player ${active ? 'active' : ''} ${p.id === game.me ? 'me' : ''}`} style={{ borderColor: c.fill }}>
            <div className="player-head">
              <span className="swatch" style={{ background: c.fill, borderColor: c.stroke }} aria-label={p.color} />
              <b className="pname">{p.name}</b>
              {p.id === game.me && <span className="tag">you</span>}
              {seat?.bot && <span className="tag" title={`Computer player (${seat.botLevel ?? 'normal'})`}>🤖</span>}
              {!online && <span className="tag warn">reconnecting…</span>}
              {waiting && <span className="tag">choosing</span>}
            </div>
            <div className="player-vp" title="Public victory points">
              {p.vp ?? p.publicVP}
              <small> VP</small>
            </div>
            <div className="player-stats">
              <span title="Resource cards"><Icon name="cards" /> {p.handCount}</span>
              <span title="Development cards"><Icon name="dev" /> {p.devCount}</span>
              <span title="Knights played"><Icon name="knight" /> {p.knightsPlayed}</span>
              <span title={`Longest ${label}`}><Icon name="road" /> {p.longest}</span>
              {Object.keys(sc.villages).length > 0 && <span title="Cloth (2 = 1 VP)"><Icon name="cloth" /> {p.cloth}</span>}
              {p.vpTokens > 0 && <span title="VP tokens found at sea"><Icon name="star" /> {p.vpTokens}</span>}
              {p.heldHarbors.length > 0 && <span title="Harbors waiting to be placed"><Icon name="anchor" /> {p.heldHarbors.length}</span>}
            </div>
            <div className="awards">
              {game.longest.holder === p.id && <span className="award"><Icon name="medal" size="1.2em" /> Longest {label}</span>}
              {game.largestArmy.holder === p.id && <span className="award"><Icon name="knight" size="1.2em" /> Largest Army</span>}
              {p.islandBonuses.length > 0 && <span className="award">Islands ×{p.islandBonuses.length}</span>}
              {Object.entries(sc.wonders).filter(([, w]) => w?.owner === p.id).map(([id, w]) => (
                <span key={id} className="award">{WONDERS[id as WonderId].name} {w!.level}/{WONDER_LEVELS}</span>
              ))}
              {sc.corsair?.fortresses.filter((f) => f.owner === p.id).map((f) => (
                <span key={f.corner} className="award">{f.captured ? 'Stronghold taken' : `Stronghold: ${f.lairs} lairs`} · ⚓{Object.values(game.ships).filter((x) => x.owner === p.id && x.warship).length} war</span>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
