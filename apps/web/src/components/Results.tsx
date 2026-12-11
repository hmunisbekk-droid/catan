import { Icon } from '../art';
import type { GameView } from '@hex/engine';
import { useStore } from '../store';
import { PLAYER_COLOR } from '../ui';

export function Results({ game: g, onExit }: { game: GameView; onExit: () => void }) {
  const { room, emit } = useStore();
  const winner = g.players.find((p) => p.id === g.winner);
  const isHost = room?.hostId === g.me;
  const maxDice = Math.max(1, ...g.stats.dice);
  const rows = [...g.players].sort((a, b) => (b.vp ?? 0) - (a.vp ?? 0));
  return (
    <div className="modal-backdrop">
      <div className="modal card results" role="dialog" aria-label="Results">
        <div className="winner-banner" style={{ background: winner ? PLAYER_COLOR[winner.color].fill : '#999', color: winner ? PLAYER_COLOR[winner.color].text : '#fff' }}>
          {winner ? <><Icon name="trophy" size="1.2em" /> {winner.name} wins!</> : 'Game ended by vote — no winner'}
        </div>
        <table className="score">
          <thead>
            <tr>
              <th>Player</th>
              <th>Settlement VP</th>
              <th>City VP</th>
              <th>VP cards</th>
              <th>Awards</th>
              <th>Islands</th>
              <th>Tokens/cloth</th>
              <th>Total</th>
              <th>Gained</th>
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
                  <td title="Resources gained from production">{p.resourcesGained}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <h3>Dice rolls</h3>
        <div className="dice-chart" aria-label="Dice distribution">
          {g.stats.dice.slice(2).map((n, i) => (
            <div key={i} className="bar-col">
              <div className="bar" style={{ height: `${(n / maxDice) * 100}%` }} title={`${i + 2}: ${n}`} />
              <small>{n}</small>
              <small className="muted">{i + 2}</small>
            </div>
          ))}
        </div>
        <div className="row gap">
          {isHost ? (
            <button className="primary" onClick={() => emit('room:playAgain')}>
              Play again
            </button>
          ) : (
            <span className="muted small">The host can start another game in this room.</span>
          )}
          <button onClick={onExit}>Leave</button>
        </div>
      </div>
    </div>
  );
}
