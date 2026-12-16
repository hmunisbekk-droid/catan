# Nastolki.uz

Board games online with friends. The site's front page (`/`) is a shelf of games; each game
lives under its own address. The first game is **Hex Settlers** (`/hex-settlers`): a
real-time, browser-based hex settlement-and-trading game for 3–4 players, built from
`Catan web game technical specification`. It uses an original name and original art, as
section 15 of the spec recommends. To add a game, list it in `apps/web/src/site.ts`.

**Live: https://nastolki.uz** (free hosting, so if nobody has played for a while the first
visit can take up to a minute to load)

## Run it

```bash
npm install
npm run dev          # API on :3001, web client on http://localhost:5173
```

Production:

```bash
npm run build        # builds apps/web/dist
npm start            # one server on :3001 (PORT env) serving the API, sockets and client
```

Engine tests (rules, privacy, random full games):

```bash
npm test
```

End-to-end tests (Playwright). They build the client, start a server on :3100 with an
empty temporary save file, and drive several browser players through real games:
lobby and validation, set-up and three turns in Classic, High Seas, Weavers' Villages and
Corsair Strongholds, spectators, reload-to-rejoin and chat.

```bash
npm run e2e          # locally uses your installed Google Chrome
```

On CI, Playwright's own Chromium is used instead (`npx playwright install chromium`).
Set `E2E_DEBUG=1` to print each move the test driver makes.

**Bots.** When there aren't enough people, the host can add computer players in the lobby
("🤖 Add bot" or "Fill with bots") and pick each bot's difficulty. Bots run on the server
(`packages/engine/src/bot.ts`) and see only what a person in their seat could see.
- **Normal** builds greedily toward the closest settlement, city or road, trades with the
  bank to finish a build, and accepts an offer only when it helps and the offerer isn't
  about to win.
- **Easy** makes noisier choices, trades less, and accepts most offers that help it.
- **Hard** favours scarce resources when settling, offers 1-for-1 trades to players who
  aren't close to winning (waiting up to 8 s for answers, `BOT_TRADE_WAIT_MS`), chases
  Longest Road when it is close, and aims the robber and steals at the leader.

In 90 simulated three-bot games hard won 57, normal 25 and easy 8
(`packages/engine/test/bot-levels.test.ts`). Bots never vote. They move every 0.8 s
(`BOT_DELAY_MS`) and pause while no person is connected.

**Disconnects (FR-6.2).** A disconnected player's turn is played automatically after 60 s.
Their seat is held for 5 minutes; then the players still connected vote to wait 5 more
minutes or to end the game with no winner. More than half voting "end" ends it; a tie, or
not voting within 60 s, means waiting. The vote is cancelled if the player comes back.
`SEAT_HOLD_MS` and `VOTE_MS` change those times (the e2e tests use a 4-second hold).

**CI** (`.github/workflows/ci.yml`) runs on pushes to `main` and on pull requests. It
has two jobs: (1) typecheck, unit tests and build; (2) the end-to-end tests. When the
end-to-end job fails it uploads the Playwright report and traces.

### Try a game alone (test-only bots)

The spec rules AI players out of the game itself. `scripts/test-bots.ts` is a **test helper**
that plays random legal moves so you can fill a room locally:

```bash
npm -w apps/server run bots -- ABC123 2      # 2 bots join your room ABC123
npm -w apps/server run bots -- new:seas 3    # 3 bots play High Seas; open the printed ?spectate link
npm -w apps/server run bots -- new:fog 4     # any mode id: base seas isles fog sands tribe weavers corsairs wonders uncharted
```

### Try a scenario's special actions (test-only fixture)

`scripts/fixture.ts` writes a game already set up for one scenario's special actions (a
harbor one ship away, a route to a village, ships at your stronghold, two cities for a
wonder…), with you to move. Stop the server first, since it overwrites `data/state.json`:

```bash
npm -w apps/server run fixture -- weavers YourNickname   # tribe, weavers, fog, corsairs, wonders
```

Then start the server again and open the printed room link.

## Deploy (permanent link)

`render.yaml` is a [Render](https://render.com) Blueprint for one web service that builds
the web app and runs the game server (real-time play included):

1. Sign in to Render with GitHub.
2. New → Blueprint → pick this repository → Apply.
3. The game is live at `https://hex-settlers-xxxx.onrender.com` (shown in the dashboard).
   Every push to `main` redeploys it.

The Blueprint uses the **free** plan: it sleeps after about 15 minutes without visitors
(the first visit then takes about a minute), and it keeps no files, so on its own it loses
games on each restart or redeploy. To keep it from sleeping, the server visits its own public address every
10 minutes (`PUBLIC_URL` in `render.yaml`, or Render's `RENDER_EXTERNAL_URL` without it); running all month uses about 744 of the
free plan's 750 monthly hours. The `Keep awake` workflow (`.github/workflows/keep-awake.yml`)
does the same from GitHub as a backup, when GitHub runs it; change its URL if you deploy your
own copy. For an always-on server that keeps games, switch to the **starter** plan and
uncomment the disk and `DATA_DIR` lines in `render.yaml`.

**Keeping games on the free plan.** Create a free Redis database at
[upstash.com](https://upstash.com) and put its REST URL and token into the
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` environment variables on Render. The
server then saves the rooms that changed there, compressed, at most every 10 seconds, and
loads them when it starts. Render's free bandwidth (5 GB a month) also counts this traffic.
A game nobody is connected to is paused.
Guest logins are signed with `SESSION_SECRET`, so they need no storage. During an update the
new server waits for the old one's last save before it takes the games over, so no move is
lost. Rooms nobody has used for 3 days are forgotten.

### Custom domain (nastolki.uz)

Once the domain is registered: in the Render dashboard open the service → Settings →
Custom Domains → add `nastolki.uz` and `www.nastolki.uz`. Render shows the DNS records to
create at the domain registrar (for the bare domain an `A` record to Render's address, for
`www` a `CNAME` to the `onrender.com` host). When DNS has spread, Render issues the HTTPS
certificate by itself and sends `www` to the bare domain. The site uses only the custom
domain: the Render subdomain is switched off (Settings → Custom Domains → Render Subdomain),
and `PUBLIC_URL` and the keep-awake workflow point at `https://nastolki.uz`.

Anywhere else, the same two commands work on any Node 20+ host: `npm ci --include=dev &&
npm run build`, then `npm start` (it listens on `PORT`; `/api/health` is the health check).

## Layout

| Path | What |
| --- | --- |
| `packages/engine` | Pure TypeScript rules engine, shared by server and client: board generation, geometry (axial coords, stable corner/edge ids), action validation, state transitions, filtered per-player views, legal-move lists, timeout auto-moves. No I/O. |
| `apps/server` | Express + Socket.IO. Guest sessions, rooms (code + invite link), public list and quick-match, lobby (colors, ready, host options, kick), server-authoritative actions with version checks, crypto-secure RNG, chat with rate limit and profanity filter, spectators, reconnect, turn timer, 60 s AFK skip, per-account game history, minimal admin API (`ADMIN_TOKEN`). State is saved after every action (to `data/state.json`, or to Upstash Redis when its keys are set) and survives restarts. |
| `apps/web` | React + Vite + Zustand. Home, Lobby (with map preview), Game, Results and Rules screens. flat SVG board, with an optional 3D board in settings (three.js via react-three-fiber, loaded on demand: drag to turn, pinch or scroll to zoom, pieces drop in); icons are 3D models (`apps/web/src/icons/models.ts`) rendered to `apps/web/public/icons` by `npm run icons`, so the game loads only the pictures; the six main terrain tiles are realistic Blender renders built entirely from code (`apps/web/scripts/blender/tiles.py`, `npm run tiles:blender`, needs Blender 4+), and the scenario tiles are painted procedurally (`apps/web/src/tiles/paint.ts`, `npm run tiles`), both to `apps/web/public/tiles`; highlights only legal spots; keyboard shortcuts (R, E, T, B, Esc); responsive down to 360 px. |

## Rules implemented

**Classic (base game, 10 VP):** variable set-up (shuffled terrain and harbors; number tokens
alphabetical-spiral or fully random with no adjacent 6/8), dice roll for the first player,
snake set-up with resources from the second settlement, production with the bank-shortage
rule, 7s with discards, robber and steal, combined or separate trade/build phases, domestic
trades (offer, accept, decline, counter, confirm; no gifts or like-for-like), harbor rates
of 4:1, 3:1 and 2:1, all 25 development cards with play timing, Longest Road (including
breaks and ties) and Largest Army, piece limits, and wins counted only on your own turn,
including hidden VP cards.

**High Seas (sea rules, 13 VP):** ships (connect to ships or buildings, never directly to
roads; one piece per edge), moving one ship per turn (open end, not built this turn), the
pirate (blocks ships, steals from ships), choosing robber or pirate on a 7 or Knight, gold
fields with choice plus the shortage rule, Longest Route (roads and ships join only at your
own building), road-or-ship set-up and Road Building, and +2 VP for your first settlement
on each outer island.

**Scenarios (4.15–4.21).** Each one is a map generator plus rule flags in
`packages/engine/src/scenarios.ts`. Names and maps are original: a new map is generated for
every game rather than copying the rulebook layouts. All of them use the sea rules unless
noted.

| Mode | VP | What's different |
| --- | --- | --- |
| Scattered Isles | 13 | Four equal islands. The islands you start on are your home; +2 VP per other island. Forest and pasture never get 2/3/11/12. The robber starts on the 12. |
| Fog Banks | 12 | The east is fog. A road or ship touching fog reveals it from a hidden stack; revealed land gets a random number and pays 1 resource (gold: your choice). |
| Across the Sands | 14 | A desert strip cuts off the far end of the home island; +2 VP for the region beyond and each small island. |
| The Lost Coast | 13 | Settle only next to numbered hexes (robber likewise). Ships pick up VP tokens, face-down development cards and harbors you place by your own coastal settlement. |
| Weavers' Villages | 14 | 3 set-up settlements. Reaching a village gives cloth, and its number pays more; 2 cloth = 1 VP. No Longest Route; locked ships; pirate needs a village relation and can steal cloth. Also ends when 5 villages are empty. |
| Corsair Strongholds | 10 | No robber, Longest Route or Largest Army. A pirate fleet circles the island and attacks. Knights make warships. Ships sail one line to your landing spot, then you attack your stronghold. Win = stronghold + 10 VP. |
| Grand Works | 10 | Claim one of five wonders when you meet its requirement, then build 4 levels. Finish first, or have 10 VP and the highest wonder. |
| Uncharted | 12 | Random islands, terrain, numbers and harbors; your start islands are home; +1 VP elsewhere. |

Judgment calls, worth checking against your rulebook:
- **Grand Works costs:** the wonder costs are placeholders I invented. They are listed on the
  Rules page and in `WONDERS`.
- **Uncharted harbors:** harbors are placed at random; players do not place them.
- **Corsair Strongholds:** strongholds are one-hex islets with 3 lairs each.

## Not built yet (vs. the spec)

- **Rulebook scenario maps:** the printed maps are not reproduced (copyright). Every
  scenario uses its own generated map instead (see above).
- **Beginner fixed map:** for the same reason, only variable set-up is offered.
- **Accounts:** email/Google accounts, PostgreSQL, Redis and the multi-instance pub/sub.
  Today there are guests only, with JSON-file persistence on a single instance.
- **Admin:** no admin UI and no bans (a minimal REST API exists).
- **Process items:** i18n files and k6 load tests.
