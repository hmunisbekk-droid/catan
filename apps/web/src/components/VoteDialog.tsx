import type { GameView } from '@hex/engine';
import { useStore } from '../store';
import { useT } from '../i18n';

/**
 * FR-6.2: after a player has been away for 5 minutes, the players still here vote to
 * wait for them or to end the game with no winner. Spectators see the vote but can't cast one.
 */

export function VoteDialog({ game: g, now }: { game: GameView; now: number }) {
  const { room, emit } = useStore();
  const t = useT();
  const v = t.vote;
  const vote = room?.vote;
  if (!room || !vote || vote.target === g.me) return null;
  const target = room.seats.find((s) => s.id === vote.target);
  const voters = room.seats.filter((s) => s.connected && s.id !== vote.target);
  const mine = g.me ? vote.votes[g.me] : undefined;
  const canVote = voters.some((s) => s.id === g.me);
  const count = (c: 'wait' | 'end') => voters.filter((s) => vote.votes[s.id] === c).length;
  const hold = v.duration(vote.holdMs);
  const secondsLeft = Math.max(0, Math.ceil((vote.endsAt - now) / 1000));
  return (
    <div className="modal-backdrop">
      <div className="modal card" role="dialog" aria-modal="true" aria-label={v.label}>
        <h2>{v.hasLeft(target?.name ?? null)}</h2>
        <p className="muted">
          {v.help(hold)}
        </p>
        <p>
          <b>{v.wait}</b> {count('wait')} · <b>{v.end}</b> {count('end')} {v.of(voters.length, secondsLeft)}
        </p>
        {canVote ? (
          <div className="row gap wrap">
            <button className="primary" aria-pressed={mine === 'wait'} onClick={() => emit('vote:cast', { choice: 'wait' })}>
              {v.waitMore(hold)}
            </button>
            <button className="danger-btn" aria-pressed={mine === 'end'} onClick={() => emit('vote:cast', { choice: 'end' })}>
              {v.endGame}
            </button>
          </div>
        ) : (
          <p className="muted">{v.onlyPlayers}</p>
        )}
        {mine && <p className="small muted">{v.youVoted(mine === 'wait')}</p>}
      </div>
    </div>
  );
}
