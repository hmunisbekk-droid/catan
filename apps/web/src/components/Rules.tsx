import { navigate } from '../nav';
import { HEX_PATH as GAME_PATH } from '../site';
import { COST_LIST, TERRAIN } from '../ui';
import { BoardDefs, HEX_PATH, ResIcon, hasTerrainArt } from '../art';
import { MODES, RESOURCES, PRODUCES, WONDERS, type Hand, type WonderId } from '@hex/engine';

const costText = (c: Partial<Hand>) => (
  <span className="res-list">
    {RESOURCES.flatMap((r) => Array.from({ length: c[r] ?? 0 }, (_, i) => <ResIcon key={r + i} r={r} size={20} title={r} />))}
  </span>
);

/** A small hex tile drawn with the board's own terrain art. */
function TerrainTile({ t }: { t: keyof typeof TERRAIN }) {
  return (
    <svg viewBox="-62 -62 124 124" className="terrain-tile" aria-hidden="true">
      {hasTerrainArt(t) ? (
        <g clipPath="url(#hexclip)">
          <use href={`#t-${t}`} />
        </g>
      ) : (
        <path d={HEX_PATH} fill={t === 'sea' ? 'url(#ocean)' : TERRAIN[t].fill} />
      )}
      <path d={HEX_PATH} fill="none" stroke="rgba(70,45,20,0.5)" strokeWidth={3} />
    </svg>
  );
}

export function Rules() {
  return (
    <main className="rules">
      <button onClick={() => navigate(GAME_PATH)}>← Hex Settlers</button>
      <h1>How to play Hex Settlers</h1>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <BoardDefs />
      </svg>

      <section className="card">
        <h2>Goal</h2>
        <p>
          Be the first to reach the victory-point target <b>on your own turn</b>: 10 VP in Classic, 13 VP in High Seas. Settlements are worth 1 VP,
          cities 2 VP. Longest Road / Route and Largest Army are worth 2 VP each, and hidden Victory Point cards 1 VP each (they count
          automatically).
        </p>
      </section>

      <section className="card">
        <h2>Terrain</h2>
        <ul className="terrain-list">
          {(Object.keys(TERRAIN) as (keyof typeof TERRAIN)[]).map((t) => (
            <li key={t}>
              <TerrainTile t={t} />
              {TERRAIN[t].label} →{' '}
              {PRODUCES[t] ? <><ResIcon r={PRODUCES[t]!} size={20} /> {PRODUCES[t]}</> : t === 'gold' ? 'any resource of your choice' : 'nothing'}
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Building costs</h2>
        <table className="score">
          <tbody>
            <tr><td>Road</td><td>{costText(COST_LIST.road)}</td><td>0 VP</td></tr>
            <tr><td>Ship (High Seas)</td><td>{costText(COST_LIST.ship)}</td><td>0 VP</td></tr>
            <tr><td>Settlement</td><td>{costText(COST_LIST.settlement)}</td><td>1 VP</td></tr>
            <tr><td>City (upgrade)</td><td>{costText(COST_LIST.city)}</td><td>2 VP</td></tr>
            <tr><td>Development card</td><td>{costText(COST_LIST.devCard)}</td><td>?</td></tr>
          </tbody>
        </table>
        <p className="small muted">Pieces per player: 15 roads, 5 settlements, 4 cities (and 15 ships in High Seas).</p>
      </section>

      <section className="card">
        <h2>Set-up</h2>
        <p>
          Players roll; the highest roll starts. Going around the table, everyone places a settlement and a road next to it. Then in reverse order
          everyone places a second settlement and road, and takes one resource from each hex next to the second settlement.
        </p>
        <p>
          <b>Distance rule:</b> a settlement can never be placed next to another settlement or city — all neighbouring corners must be empty.
        </p>
      </section>

      <section className="card">
        <h2>Your turn</h2>
        <ol>
          <li>
            <b>Roll</b> the dice. Every hex showing that number produces: 1 card per adjacent settlement, 2 per city. The hex with the robber produces
            nothing. If the bank can't pay everyone a resource, nobody gets it (unless only one player is owed — they get what's left).
          </li>
          <li>
            <b>Rolled a 7?</b> Nobody produces. Everyone with 8+ cards discards half (rounded down). You move the robber to a new hex and steal one random
            card from a player with a building there.
          </li>
          <li>
            <b>Trade</b> with the other players (only with you, on your turn) or with the bank at 4:1 — 3:1 at a generic harbor, 2:1 for the resource
            shown on a special harbor.
          </li>
          <li>
            <b>Build</b> roads, settlements, cities, buy development cards. Then end your turn.
          </li>
        </ol>
      </section>

      <section className="card">
        <h2>Development cards</h2>
        <ul>
          <li><b>Knight</b> — move the robber and steal. 3+ knights and the most played earns Largest Army.</li>
          <li><b>Road Building</b> — place 2 free roads (or ships).</li>
          <li><b>Year of Plenty</b> — take any 2 resources from the bank.</li>
          <li><b>Monopoly</b> — name a resource; everyone gives you all of it.</li>
          <li><b>Victory Point</b> — hidden 1 VP.</li>
        </ul>
        <p className="small muted">One development card per turn, any time in your turn (even before rolling) — but not on the turn you bought it.</p>
      </section>

      <section className="card">
        <h2>High Seas</h2>
        <ul>
          <li><b>Ships</b> are built on sea edges and must connect to your ships or buildings (never directly to a road).</li>
          <li>Once per turn you may <b>move a ship</b> with an open end that wasn't built this turn.</li>
          <li>On a 7 or a Knight, move the robber <i>or</i> the <b>pirate</b>. The pirate steals from players with ships next to it and blocks ships there.</li>
          <li><b>Gold fields</b> pay any resource you choose.</li>
          <li><b>Longest Route</b> counts roads and ships together — they join only at your own settlement or city.</li>
          <li>Your first settlement on each of the three outer islands is worth <b>+2 VP</b>.</li>
        </ul>
      </section>

      <section className="card">
        <h2>Scenarios</h2>
        <p className="small muted">All scenarios use the High Seas rules unless they say otherwise. Every map is generated fresh each game.</p>
        {MODES.filter((m) => m.id !== 'base' && m.id !== 'seas').map((m) => (
          <div key={m.id}>
            <h3>
              {m.name} <small className="muted">· {m.vpTarget} VP</small>
            </h3>
            <ul>
              {m.rules.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            {m.id === 'wonders' && (
              <table className="small">
                <tbody>
                  {(Object.keys(WONDERS) as WonderId[]).map((w) => (
                    <tr key={w}>
                      <td><b>{WONDERS[w].name}</b></td>
                      <td>{WONDERS[w].requirement}</td>
                      <td>start {costText(WONDERS[w].start)}</td>
                      <td>each level {costText(WONDERS[w].level)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </section>
    </main>
  );
}
