import { useMemo, useState } from 'react';
import { BOT_LEVELS as LEVELS, COLORS, buildGeometry, generateScenario, type BotLevel, type GameSettings } from '@hex/engine';
import { useStore } from '../store';
import { PLAYER_COLOR } from '../ui';
import { BoardSvg } from './Board';
import { ChatPanel } from './Chat';
import { useT } from '../i18n';
import { ModePicker } from './ModePicker';
import { LangSwitch } from './LangSwitch';


function Setting<T extends string | number | boolean>({ label, value, choices, disabled, change }: {
  label: string;
  value: T;
  choices: [T, string][];
  disabled: boolean;
  change: (value: T) => void;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend>{label}</legend>
      <div>
        {choices.map(([option, text]) => (
          <button key={String(option)} aria-pressed={value === option}
            onClick={() => { if (value !== option) change(option); }}>{text}</button>
        ))}
      </div>
    </fieldset>
  );
}

export function Lobby({ me, onExit }: { me: string; onExit: () => void }) {
  const { room, emit } = useStore();
  const t = useT();
  const LEVEL_LABEL: Record<BotLevel, string> = t.lobby.botLevels;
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
  const mode = t.modes[settings.mode];
  const allReady = room.seats.length >= 3 && room.seats.every((s) => s.ready);
  const link = `${location.origin}/room/${room.code}`;

  const update = (patch: Partial<GameSettings>) => emit('room:updateSettings', { settings: { ...settings, ...patch } });

  return (
    <main className="lobby">
      <section className="card lobby-main">
        <div className="row spread">
          <div>
            <div className="muted small">{t.lobby.roomCode}</div>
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
              {copied ? t.lobby.copied : t.lobby.copyLink}
            </button>
            <button onClick={onExit}>{t.common.leave}</button>
            <LangSwitch />
          </div>
        </div>

        <h2>{t.lobby.players(room.seats.length)}</h2>
        <ul className="seats">
          {room.seats.map((s) => (
            <li key={s.id} className="seat">
              <span className="swatch" style={{ background: PLAYER_COLOR[s.color].fill, borderColor: PLAYER_COLOR[s.color].stroke }} />
              <b>{s.name}</b>
              {s.bot && <span className="tag">🤖 {t.lobby.bot}</span>}
              {s.bot &&
                (isHost ? (
                  <select className="bot-level" aria-label={t.lobby.difficultyFor(s.name)} value={s.botLevel ?? 'normal'} onChange={(e) => emit('room:botLevel', { playerId: s.id, level: e.target.value })}>
                    {LEVELS.map((l) => (
                      <option key={l} value={l}>{LEVEL_LABEL[l]}</option>
                    ))}
                  </select>
                ) : (
                  <span className="tag">{LEVEL_LABEL[s.botLevel ?? 'normal']}</span>
                ))}
              {s.id === room.hostId && <span className="tag">{t.lobby.host}</span>}
              {!s.connected && <span className="tag warn">{t.lobby.offline}</span>}
              <span className={`tag ${s.ready ? 'ok' : ''}`}>{s.ready ? t.lobby.ready : t.lobby.notReady}</span>
              {isHost && s.id !== me && (
                <button className="link" aria-label={s.bot ? t.lobby.removeName(s.name) : t.lobby.kickName(s.name)} onClick={() => emit('room:kick', { playerId: s.id })}>
                  {s.bot ? t.lobby.remove : t.lobby.kick}
                </button>
              )}
            </li>
          ))}
          {room.seats.length < 3 && <li className="muted">{t.lobby.waitingFor(3 - room.seats.length)}</li>}
        </ul>
        {isHost && room.seats.length < 4 && (
          <div className="row gap wrap" style={{ marginBottom: 12 }}>
            <label className="row gap small">
              {t.lobby.difficulty}
              <select aria-label={t.lobby.newBotDifficulty} value={newLevel} onChange={(e) => setNewLevel(e.target.value as BotLevel)}>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>{LEVEL_LABEL[l]}</option>
                ))}
              </select>
            </label>
            <button onClick={() => emit('room:addBot', { level: newLevel })}>🤖 {t.lobby.addBot}</button>
            {room.seats.length < 3 && (
              <button onClick={() => Array.from({ length: 3 - room.seats.length }, () => emit('room:addBot', { level: newLevel }))}>
                {t.lobby.fillBots(3 - room.seats.length)}
              </button>
            )}
            <span className="muted small">{t.lobby.botsHelp}</span>
          </div>
        )}

        {mySeat ? (
          <>
            <div className="row gap wrap">
              <span className="muted">{t.lobby.yourColor}</span>
              {COLORS.map((c) => {
                const taken = room.seats.some((s) => s.color === c && s.id !== me);
                return (
                  <button
                    key={c}
                    className={`color-btn ${mySeat.color === c ? 'selected' : ''}`}
                    disabled={taken}
                    aria-label={`${t.lobby.colors[c]}${taken ? ` (${t.lobby.taken})` : ''}`}
                    style={{ background: PLAYER_COLOR[c].fill, color: PLAYER_COLOR[c].text }}
                    onClick={() => emit('room:setColor', { color: c })}
                  >
                    {t.lobby.colors[c]}
                  </button>
                );
              })}
            </div>
            <div className="row gap" style={{ marginTop: 12 }}>
              <button className={mySeat.ready ? '' : 'primary'} onClick={() => emit('room:ready', { ready: !mySeat.ready })}>
                {mySeat.ready ? t.lobby.notReady : t.lobby.imReady}
              </button>
              {isHost && (
                <button className="primary" disabled={!allReady} onClick={() => emit('room:start')}>
                  {t.lobby.start}
                </button>
              )}
            </div>
            {isHost && !allReady && <p className="muted small">{t.lobby.startsWhen}</p>}
          </>
        ) : (
          <p className="muted">{t.lobby.spectator}</p>
        )}

        <h2>{t.lobby.options}</h2>
        <ModePicker mode={settings.mode} onChange={isHost ? mode => update({ mode }) : undefined} compact />
        <div className="room-settings">
          <Setting label={t.lobby.tokens} disabled={!isHost} value={settings.tokenMethod}
            choices={[[ 'random', t.lobby.tokensRandom ], [ 'alphabetical', t.lobby.tokensSpiral ]]}
            change={tokenMethod => update({ tokenMethod })} />
          <Setting label={t.lobby.phases} disabled={!isHost} value={settings.separatePhases}
            choices={[[false, t.lobby.phasesCombined], [true, t.lobby.phasesSeparate]]}
            change={separatePhases => update({ separatePhases })} />
          <Setting label={t.lobby.timer} disabled={!isHost} value={settings.turnTimer}
            choices={[[0, t.lobby.off], [60, t.lobby.seconds(60)], [90, t.lobby.seconds(90)], [120, t.lobby.seconds(120)]]}
            change={turnTimer => update({ turnTimer })} />
          <Setting label={t.lobby.visibility} disabled={!isHost} value={room.isPublic}
            choices={[[false, t.lobby.private], [true, t.lobby.public]]}
            change={isPublic => emit('room:updateSettings', { isPublic })} />
        </div>
        {mode.rules.length > 1 && (
          <ul className="small mode-rules">
            {mode.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card lobby-side">
        <h3>{t.lobby.preview}</h3>
        <p className="muted small">{t.lobby.previewHelp}</p>
        <div className="preview">
          <BoardSvg hexes={preview.hexes} harbors={preview.harbors} geo={preview.geo} scenario={preview.scenario} />
        </div>
        <ChatPanel />
      </section>
    </main>
  );
}
