import { useMemo, useState } from 'react';
import { BOT_LEVELS as LEVELS, COLORS, MODES, buildGeometry, generateScenario, type BotLevel, type GameSettings } from '@hex/engine';
import { useStore } from '../store';
import { PLAYER_COLOR } from '../ui';
import { BoardSvg } from './Board';
import { ChatPanel } from './Chat';

const LEVEL_LABEL: Record<BotLevel, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

export function Lobby({ me, onExit }: { me: string; onExit: () => void }) {
  const { room, emit } = useStore();
  const [copied, setCopied] = useState(false);
  const [newLevel, setNewLevel] = useState<BotLevel>('normal');
  const settings = room!.settings;
  const previewSeed = useMemo(() => {
    let x = 12345;
    return () => ((x = (x * 16807) % 2147483647) / 2147483647);
  }, []);
  const preview = useMemo(() => {
    const m = generateScenario(settings.mode, Math.max(3, room?.seats.length ?? 4), settings.tokenMethod, previewSeed);
    return { hexes: m.hexes, harbors: m.harbors, geo: buildGeometry(m.hexes), scenario: m.scenario };
  }, [settings.mode, settings.tokenMethod, previewSeed, room?.seats.length]);

  if (!room) return null;
  const isHost = room.hostId === me;
  const mySeat = room.seats.find((s) => s.id === me);
  const mode = MODES.find((m) => m.id === settings.mode)!;
  const allReady = room.seats.length >= 3 && room.seats.every((s) => s.ready);
  const link = `${location.origin}/room/${room.code}`;

  const update = (patch: Partial<GameSettings>) => emit('room:updateSettings', { settings: { ...settings, ...patch } });

  return (
    <main className="lobby">
      <section className="card lobby-main">
        <div className="row spread">
          <div>
            <div className="muted small">Room code</div>
            <div className="room-code">{room.code}</div>
          </div>
          <div className="row gap">
            <button
              onClick={() => {
                navigator.clipboard?.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? 'Copied!' : 'Copy invite link'}
            </button>
            <button onClick={onExit}>Leave</button>
          </div>
        </div>

        <h2>Players ({room.seats.length}/4)</h2>
        <ul className="seats">
          {room.seats.map((s) => (
            <li key={s.id} className="seat">
              <span className="swatch" style={{ background: PLAYER_COLOR[s.color].fill, borderColor: PLAYER_COLOR[s.color].stroke }} />
              <b>{s.name}</b>
              {s.bot && <span className="tag">🤖 bot</span>}
              {s.bot &&
                (isHost ? (
                  <select className="bot-level" aria-label={`Difficulty for ${s.name}`} value={s.botLevel ?? 'normal'} onChange={(e) => emit('room:botLevel', { playerId: s.id, level: e.target.value })}>
                    {LEVELS.map((l) => (
                      <option key={l} value={l}>{LEVEL_LABEL[l]}</option>
                    ))}
                  </select>
                ) : (
                  <span className="tag">{LEVEL_LABEL[s.botLevel ?? 'normal']}</span>
                ))}
              {s.id === room.hostId && <span className="tag">host</span>}
              {!s.connected && <span className="tag warn">offline</span>}
              <span className={`tag ${s.ready ? 'ok' : ''}`}>{s.ready ? 'Ready' : 'Not ready'}</span>
              {isHost && s.id !== me && (
                <button className="link" aria-label={`${s.bot ? 'Remove' : 'Kick'} ${s.name}`} onClick={() => emit('room:kick', { playerId: s.id })}>
                  {s.bot ? 'remove' : 'kick'}
                </button>
              )}
            </li>
          ))}
          {room.seats.length < 3 && <li className="muted">Waiting for at least {3 - room.seats.length} more player(s)…</li>}
        </ul>
        {isHost && room.seats.length < 4 && (
          <div className="row gap wrap" style={{ marginBottom: 12 }}>
            <label className="row gap small">
              Difficulty
              <select aria-label="New bot difficulty" value={newLevel} onChange={(e) => setNewLevel(e.target.value as BotLevel)}>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>{LEVEL_LABEL[l]}</option>
                ))}
              </select>
            </label>
            <button onClick={() => emit('room:addBot', { level: newLevel })}>🤖 Add bot</button>
            {room.seats.length < 3 && (
              <button onClick={() => Array.from({ length: 3 - room.seats.length }, () => emit('room:addBot', { level: newLevel }))}>
                Fill with bots ({3 - room.seats.length})
              </button>
            )}
            <span className="muted small">Bots play their own turns. Easy bots make loose choices; hard bots trade with you, chase Longest Road and target the leader.</span>
          </div>
        )}

        {mySeat ? (
          <>
            <div className="row gap wrap">
              <span className="muted">Your color:</span>
              {COLORS.map((c) => {
                const taken = room.seats.some((s) => s.color === c && s.id !== me);
                return (
                  <button
                    key={c}
                    className={`color-btn ${mySeat.color === c ? 'selected' : ''}`}
                    disabled={taken}
                    aria-label={`${c}${taken ? ' (taken)' : ''}`}
                    style={{ background: PLAYER_COLOR[c].fill, color: PLAYER_COLOR[c].text }}
                    onClick={() => emit('room:setColor', { color: c })}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
            <div className="row gap" style={{ marginTop: 12 }}>
              <button className={mySeat.ready ? '' : 'primary'} onClick={() => emit('room:ready', { ready: !mySeat.ready })}>
                {mySeat.ready ? 'Not ready' : "I'm ready"}
              </button>
              {isHost && (
                <button className="primary" disabled={!allReady} onClick={() => emit('room:start')}>
                  Start game
                </button>
              )}
            </div>
            {isHost && !allReady && <p className="muted small">The game starts when 3–4 players are ready.</p>}
          </>
        ) : (
          <p className="muted">You are watching this room as a spectator.</p>
        )}

        <h2>Game options</h2>
        <div className="options">
          <label className="field">
            <span>Mode</span>
            <select disabled={!isHost} value={settings.mode} onChange={(e) => update({ mode: e.target.value as GameSettings['mode'] })}>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.vpTarget} VP)
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Number tokens</span>
            <select disabled={!isHost} value={settings.tokenMethod} onChange={(e) => update({ tokenMethod: e.target.value as GameSettings['tokenMethod'] })}>
              <option value="random">Fully random (no adjacent 6/8)</option>
              <option value="alphabetical">Alphabetical spiral</option>
            </select>
          </label>
          <label className="field">
            <span>Trade / build</span>
            <select disabled={!isHost} value={settings.separatePhases ? 'sep' : 'comb'} onChange={(e) => update({ separatePhases: e.target.value === 'sep' })}>
              <option value="comb">Combined phase</option>
              <option value="sep">Separate phases (beginners)</option>
            </select>
          </label>
          <label className="field">
            <span>Turn timer</span>
            <select disabled={!isHost} value={settings.turnTimer} onChange={(e) => update({ turnTimer: Number(e.target.value) as GameSettings['turnTimer'] })}>
              <option value={0}>Off</option>
              <option value={60}>60 s</option>
              <option value={90}>90 s</option>
              <option value={120}>120 s</option>
            </select>
          </label>
          <label className="field">
            <span>Visibility</span>
            <select disabled={!isHost} value={room.isPublic ? 'pub' : 'priv'} onChange={(e) => emit('room:updateSettings', { isPublic: e.target.value === 'pub' })}>
              <option value="priv">Private (invite link)</option>
              <option value="pub">Public (listed)</option>
            </select>
          </label>
        </div>
        <p className="muted small">{mode.description}</p>
        {mode.rules.length > 1 && (
          <ul className="small mode-rules">
            {mode.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card lobby-side">
        <h3>Map preview</h3>
        <p className="muted small">Example layout — a new map is generated when the game starts.</p>
        <div className="preview">
          <BoardSvg hexes={preview.hexes} harbors={preview.harbors} geo={preview.geo} scenario={preview.scenario} />
        </div>
        <ChatPanel />
      </section>
    </main>
  );
}
