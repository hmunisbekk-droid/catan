import type { GameView } from '@hex/engine';
import { useStore } from '../store';

/**
 * FR-6.2: after a player has been away for 5 minutes, the players still here vote to
 * wait for them or to end the game with no winner. Spectators see the vote but can't cast one.
 */
function duration(ms: number) {
  const [n, unit] = ms >= 60_000 ? [Math.round(ms / 60_000), 'minute'] : [Math.round(ms / 1000), 'second'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function VoteDialog({ game: g, now }: { game: GameView; now: number }) {
  const { room, emit } = useStore();
  const vote = room?.vote;
  if (!room || !vote || vote.target === g.me) return null;
  const target = room.seats.find((s) => s.id === vote.target);
  const voters = room.seats.filter((s) => s.connected && s.id !== vote.target);
  const mine = g.me ? vote.votes[g.me] : undefined;
  const canVote = voters.some((s) => s.id === g.me);
  const count = (c: 'wait' | 'end') => voters.filter((s) => vote.votes[s.id] === c).length;
  const hold = duration(vote.holdMs);
  const secondsLeft = Math.max(0, Math.ceil((vote.endsAt - now) / 1000));
  return (
    <div className="modal-backdrop">
      <div className="modal card" role="dialog" aria-modal="true" aria-label="Disconnect vote">
        <h2>{target?.name ?? 'A player'} has left</h2>
        <p className="muted">
          They have been disconnected for {hold}. Wait {hold} more for them, or end the game now with no winner? Ending needs more than half of the votes; anyone who doesn't vote counts as waiting.
        </p>
        <p>
          <b>Wait</b> {count('wait')} · <b>End</b> {count('end')} of {voters.length} — {secondsLeft}s left
        </p>
        {canVote ? (
          <div className="row gap wrap">
            <button className="primary" aria-pressed={mine === 'wait'} onClick={() => emit('vote:cast', { choice: 'wait' })}>
              Wait {hold} more
            </button>
            <button className="danger-btn" aria-pressed={mine === 'end'} onClick={() => emit('vote:cast', { choice: 'end' })}>
              End game, no winner
            </button>
          </div>
        ) : (
          <p className="muted">Only players can vote.</p>
        )}
        {mine && <p className="small muted">You voted to {mine === 'wait' ? 'wait' : 'end the game'}. You can change your vote until it closes.</p>}
      </div>
    </div>
  );
}
