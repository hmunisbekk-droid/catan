import { Icon } from '../art';
import type { GameView } from '@hex/engine';
import { useStore } from '../store';
import { PLAYER_COLOR } from '../ui';
import { useT } from '../i18n';

export function Results({ game: g, onExit }: { game: GameView; onExit: () => void }) {
  const { emit } = useStore();
  const t = useT();
  const rs = t.results;
  const winner = g.players.find((p) => p.id === g.winner);
  // Any player (not a spectator) may start the next match for the whole table.
  const isPlayer = g.players.some((p) => p.id === g.me);
  const maxDice = Math.max(1, ...g.stats.dice);
  const rows = [...g.players].sort((a, b) => (b.vp ?? 0) - (a.vp ?? 0));
  return (
    <div className="modal-backdrop">
      <div className="modal card results" role="dialog" aria-label={rs.title}>
        <div className="winner-banner" style={{ background: winner ? PLAYER_COLOR[winner.color].fill : '#999', color: winner ? PLAYER_COLOR[winner.color].text : '#fff' }}>
          {winner ? <><Icon name="trophy" size="1.2em" /> {rs.wins(winner.name)}</> : rs.byVote}
        </div>
        <table className="score">
          <thead>
            <tr>
              {rs.cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const b = p.breakdown!;
              return (
                <tr key={p.id}>
                  <td>
                    <span className="swatch" style={{ background: PLAYER_COLOR[p.color].fill }} /> {p.name}
                  </td>
                  <td>{b.settlements}</td>
                  <td>{b.cities}</td>
                  <td>{b.vpCards}</td>
                  <td>{b.longest + b.army}</td>
                  <td>{b.islands}</td>
                  <td>{b.tokens + b.cloth}</td>
                  <td>
                    <b>{p.vp}</b>
                  </td>
                  <td title={rs.gainedHelp}>{p.resourcesGained}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <h3>{rs.dice}</h3>
        <div className="dice-chart" aria-label={rs.diceLabel}>
          {g.stats.dice.slice(2).map((n, i) => (
            <div key={i} className="bar-col">
              <div className="bar" style={{ height: `${(n / maxDice) * 100}%` }} title={`${i + 2}: ${n}`} />
              <small>{n}</small>
              <small className="muted">{i + 2}</small>
            </div>
          ))}
        </div>
        <div className="row gap">
          {isPlayer && (
            <button className="primary" onClick={() => emit('room:playAgain')}>
              {rs.playAgain}
            </button>
          )}
          <button onClick={onExit}>{t.common.leave}</button>
        </div>
      </div>
    </div>
  );
}
