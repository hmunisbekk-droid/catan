import { useMemo, useState } from 'react';
import { BOT_LEVELS as LEVELS, COLORS, MODES, buildGeometry, generateScenario, type BotLevel, type GameSettings } from '@hex/engine';
import { useStore } from '../store';
import { PLAYER_COLOR } from '../ui';
import { BoardSvg } from './Board';
import { ChatPanel } from './Chat';
import { useT } from '../i18n';
import { LangSwitch } from './LangSwitch';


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
        <div className="options">
          <label className="field">
            <span>{t.lobby.mode}</span>
            <select disabled={!isHost} value={settings.mode} onChange={(e) => update({ mode: e.target.value as GameSettings['mode'] })}>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {t.modes[m.id].name} ({m.vpTarget} {t.common.vp})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t.lobby.tokens}</span>
            <select disabled={!isHost} value={settings.tokenMethod} onChange={(e) => update({ tokenMethod: e.target.value as GameSettings['tokenMethod'] })}>
              <option value="random">{t.lobby.tokensRandom}</option>
              <option value="alphabetical">{t.lobby.tokensSpiral}</option>
            </select>
          </label>
          <label className="field">
            <span>{t.lobby.phases}</span>
            <select disabled={!isHost} value={settings.separatePhases ? 'sep' : 'comb'} onChange={(e) => update({ separatePhases: e.target.value === 'sep' })}>
              <option value="comb">{t.lobby.phasesCombined}</option>
              <option value="sep">{t.lobby.phasesSeparate}</option>
            </select>
          </label>
          <label className="field">
            <span>{t.lobby.timer}</span>
            <select disabled={!isHost} value={settings.turnTimer} onChange={(e) => update({ turnTimer: Number(e.target.value) as GameSettings['turnTimer'] })}>
              <option value={0}>{t.lobby.off}</option>
              <option value={60}>{t.lobby.seconds(60)}</option>
              <option value={90}>{t.lobby.seconds(90)}</option>
              <option value={120}>{t.lobby.seconds(120)}</option>
            </select>
          </label>
          <label className="field">
            <span>{t.lobby.visibility}</span>
            <select disabled={!isHost} value={room.isPublic ? 'pub' : 'priv'} onChange={(e) => emit('room:updateSettings', { isPublic: e.target.value === 'pub' })}>
              <option value="priv">{t.lobby.private}</option>
              <option value="pub">{t.lobby.public}</option>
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
