import { Icon } from '../art';
import { WONDER_LEVELS, type GameView, type WonderId } from '@hex/engine';
import { useStore } from '../store';
import { PLAYER_COLOR } from '../ui';
import { useT } from '../i18n';

// One shared empty list: a new [] per call makes the store think it changed, forever.
const NO_SEATS: never[] = [];

export function Players({ game }: { game: GameView }) {
  const seats = useStore((s) => s.room?.seats ?? NO_SEATS);
  const t = useT();
  const pl = t.players;
  const longest = pl.longest(game.mode !== 'base');
  const sc = game.scenario;
  return (
    <section className="players" aria-label={pl.label}>
      {game.players.map((p) => {
        const c = PLAYER_COLOR[p.color];
        const active = game.turn.active === p.id && game.phase !== 'ended';
        const seat = seats.find((s) => s.id === p.id);
        const online = seat?.connected ?? true;
        const waiting = game.pendingDiscards[p.id] !== undefined || game.pendingGold[p.id] !== undefined;
        return (
          <div key={p.id} data-pid={p.id} className={`player ${active ? 'active' : ''} ${p.id === game.me ? 'me' : ''}`} style={{ borderColor: c.fill }}>
            <div className="player-head">
              <span className="swatch" style={{ background: c.fill, borderColor: c.stroke }} aria-label={t.lobby.colors[p.color]} />
              <b className="pname">{p.name}</b>
              {p.id === game.me && <span className="tag">{pl.you}</span>}
              {seat?.bot && <span className="tag" title={pl.computer(t.lobby.botLevels[seat.botLevel ?? 'normal'])}>🤖</span>}
              {!online && <span className="tag warn">{pl.reconnecting}</span>}
              {waiting && <span className="tag">{pl.choosing}</span>}
            </div>
            <div className="player-vp" title={pl.publicVp}>
              {p.vp ?? p.publicVP}
              <small> {t.common.vp}</small>
            </div>
            <div className="player-stats">
              <span title={pl.resourceCards}><Icon name="cards" /> {p.handCount}</span>
              <span title={pl.devCards}><Icon name="dev" /> {p.devCount}</span>
              <span title={pl.knights}><Icon name="knight" /> {p.knightsPlayed}</span>
              <span title={longest}><Icon name="road" /> {p.longest}</span>
              {Object.keys(sc.villages).length > 0 && <span title={pl.cloth}><Icon name="cloth" /> {p.cloth}</span>}
              {p.vpTokens > 0 && <span title={pl.tokens}><Icon name="star" /> {p.vpTokens}</span>}
              {p.heldHarbors.length > 0 && <span title={pl.harbors}><Icon name="anchor" /> {p.heldHarbors.length}</span>}
            </div>
            <div className="awards">
              {game.longest.holder === p.id && <span className="award"><Icon name="medal" size="1.2em" /> {longest}</span>}
              {game.largestArmy.holder === p.id && <span className="award"><Icon name="knight" size="1.2em" /> {pl.largestArmy}</span>}
              {p.islandBonuses.length > 0 && <span className="award">{pl.islands(p.islandBonuses.length)}</span>}
              {Object.entries(sc.wonders).filter(([, w]) => w?.owner === p.id).map(([id, w]) => (
                <span key={id} className="award">{t.wonders[id as WonderId].name} {w!.level}/{WONDER_LEVELS}</span>
              ))}
              {sc.corsair?.fortresses.filter((f) => f.owner === p.id).map((f) => (
                <span key={f.corner} className="award">{f.captured ? pl.strongholdTaken : pl.stronghold(f.lairs)} · ⚓{Object.values(game.ships).filter((x) => x.owner === p.id && x.warship).length} {pl.war}</span>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
