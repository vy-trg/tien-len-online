# Tiến Lên Online

Play Tiến Lên (Thirteen) with friends on your own phone — in English or Vietnamese.
No real money, no betting, no coins for sale.

## The problem
My friends in Australia and my family and friends in Vietnam want to play Tiến Lên together, but we can't sit at the same table.
Most Tiến Lên apps are full of ads, push you to buy coins, have no private rooms for friends, and only speak one language, so my Australian friends can't learn the rules.
Today we just don't play, or someone explains the rules over a video call.
This app gives each player their own hand on their phone, in English or Vietnamese, with bots for empty seats.

**Success means:** four friends (two in Australia, two in Vietnam) finish a full game on their phones without anyone explaining the rules.

## Architecture
```mermaid
flowchart LR
  A[Phone - EN] <-- Socket.IO --> S
  B[Phone - VI] <-- Socket.IO --> S
  subgraph S[Server: Node 22 + Express 5, authoritative]
    R[packages/rules: pure functions]
    G[Game state machine]
    BOT[Bots]
  end
  S -- append events --> DB[(PostgreSQL: game_events, users, friends)]
  DB -- replay on restart --> S
  R -. shared .-> C[Client: highlights legal plays]
```

## Event sourcing and restart recovery
Every change in a room (a player joins, the deal, a play, a pass) is an event. The server writes it to `game_events` first and only then updates its memory, so the log is the source of truth and the room in memory is a copy that can be rebuilt. This gives us:

- **Restarts lose nothing.** Replaying the log goes through the same pure `applyEvent` as live play, so it ends in the same hands, table, turn and scores.
- **No second copy to keep in sync.** There is no saved snapshot that could disagree with the history.
- **Safe writes.** `(game_id, seq)` is unique, so two writers cannot both add the next event.

```mermaid
sequenceDiagram
  participant P as Player
  participant S as Server
  participant DB as PostgreSQL
  P->>S: game:play
  S->>DB: append Played (seq n)
  S-->>P: state
  Note over S: restart, memory is lost
  S->>S: start listening, wait for the instance lock
  S->>DB: load active games and their events
  DB-->>S: events 0..n
  S->>S: replay into rooms, schedule bots, become active
  P->>S: room:rejoin (seat token)
  S-->>P: the same state
```

On startup the server recovers every room with an event in the last 30 minutes, including rooms on the Results screen. Lobbies and games idle for longer, and rooms every human has left, get a `GameAbandoned` event and are not loaded again. Only the sha256 of a seat token is in the log; the token itself stays on the player's phone.

### One active server
Only one server at a time may change rooms. It is the one that holds a Postgres session advisory lock, on a connection of its own.

- A new server starts listening at once and answers `/api/health` with `{ ok, db, active: false }`. The host stops the old server only after the new one is healthy, so waiting for the lock before listening would block both forever.
- On `SIGTERM` the old server finishes the work it accepted, closes its connections and releases the lock. The new one takes the lock, recovers the rooms and becomes active.
- Until then every socket event is answered with `SERVER_STARTING`. Clients keep their seat token and try again every 2 seconds.
- If the lock connection drops, the server stops handling events at once, takes the lock again and rebuilds its rooms from the log.
- If the log has an event the server does not know (`CONFLICT`), it reloads that room and sends everyone the fresh state.
- If the database is down at startup, the server stays up, inactive, and keeps trying.

## Turn timer and pause
The server decides both; the phone only shows them.

- **Time per turn** is 30 seconds by default. The host can pick 30, 45, 60 or Off in the lobby and on the Results screen. The choice is in the event log (`GameCreated.turnSeconds`, `TimerSet`), so it survives a restart. Rooms from logs without it have no timer.
- **When time runs out**, the server passes, or leads the lowest legal single. The event has `auto: true`. The timeout waits in the same room queue as plays and does nothing if the turn is already over, so a last-moment play never counts twice. There is one extra second for network delay.
- **A late play or pass never counts for a later turn.** The state has a turn number, and the phone sends it back with each move. If that turn is over, the server answers `TURN_OVER`.
- **The state holds remaining milliseconds**, never clock times, because phone clocks differ. A tab that was hidden asks for a fresh state (`room:sync`) before it shows the countdown again.
- **The clock stops** while no human is connected and goes on with at least 10 seconds. After a restart the current turn gets its full time. Bots and practice games have no timer.
- **Pause:** any human with cards can pause, 3 times per game, with or without a timer. Only they can resume. It also ends by itself after 5 minutes, or 30 seconds after they disconnect. Then the turn goes on with the time that was left, at least 10 seconds.
- **A pause is only in memory.** A restart ends it and resets the number of pauses used.
- **Rollback:** a server version from before the timer cannot replay a log with a `TimerSet` event. It skips those rooms on startup; other rooms are fine.

## Leaving during a game
Home always offers a way out. It is final: the seat token stops working at once.

- **With cards left**, a Medium bot takes the seat, the hand and the turn, and starts at 0 points. **Already out of cards**, the player keeps their name and place in this game's results, and the bot joins at the next game.
- **The room goes on.** The host role moves to the lowest-numbered connected person, the leaver's pause ends, and the others are told. The time of the player on turn does not change. When the last human leaves, the room closes.
- **In the event log:** `PlayerLeft` with `phase: "playing"`, then `PlayerJoined` for the bot if the seat still has cards, written together.
- **Rollback:** a server version from before this cannot replay a log with such an event. It skips those rooms on startup; other rooms are fine.

## Match to 10 points
The host can choose "Play to: 10 points" in the lobby and on the Results screen; the default is no limit. The rules are in [docs/rules.md](docs/rules.md).

- **In the event log:** `MatchSet` holds the choice. Points, ties and the winner are not stored; replay works them out from `GameFinished`, so they survive a restart. Logs without `MatchSet` have no limit.
- **One pure function** gives the points for a game: `gamePoints` in `server/src/game/match.ts`. Totals may go below 0.
- **The match and the room scoreboard are separate.** A game counts for one or the other, never both.
- **Rollback:** a server version from before the match cannot replay a log with a `MatchSet` event, even if the match was switched off again. It skips those rooms on startup; other rooms are fine.

## Deploy
The Docker image holds the server and the built client. It applies the migrations and then starts the server on `0.0.0.0:$PORT`.

**The database URL must be a direct connection, not a pooled one.** A transaction pooler (PgBouncer, Neon's `-pooler` host) hands each query to any session, so the lock would not hold. `sslmode=verify-full` encrypts the connection and checks the server's certificate and host name. For a private CA, add `&sslrootcert=/path/to/ca.pem`.

**Migrations run while the old server is still playing**, so each one must work with the previous version of the code too: add columns first, remove them in a later deploy.

### Render (free) + Neon (free)
1. In Neon, create a project in a region close to the Render region you will use. Under *Connect*, turn **Connection pooling off** and copy the URL. The host must not contain `-pooler`.
2. In that URL, set `sslmode=verify-full` (Neon gives `sslmode=require`; keep any other parameter).
3. In Render, create a **Web Service** from this repository: language **Docker**, instance type **Free**.
4. Add the environment variable `DATABASE_URL` with the Neon URL. Do not set `PORT`; Render does.
5. Set the health check path to `/api/health` and deploy.
6. Open `https://<your-service>.onrender.com/api/health`. It should show `"db":true,"active":true` within a few seconds.

Free-tier limits, checked in December 2026 ([Render](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts), [Neon](https://neon.com/docs/introduction/plans)):

- **Render sleeps after 15 minutes without inbound traffic**, and waking takes about a minute. WebSocket messages count as traffic, heartbeats included. So the client has a socket only while it is in a room, a tab hidden for 10 minutes lets go of it, and the server closes rooms idle for 30 minutes.
- **Render gives 750 instance hours a month** per workspace, and suspends free services when they run out.
- **Neon gives 100 CU-hours a month** per project and suspends the database when they run out. It sleeps after 5 minutes without activity. While the server is awake its lock check keeps Neon awake too; both sleep once Render does.
- An uptime monitor that calls the server regularly keeps both awake and uses up these hours.
- **During a deploy, rooms pause for about a minute.** Render sends new connections to the new server but [stops the old one 60 seconds later](https://render.com/docs/deploys). Players already in a room keep playing on the old one; anyone who connects in between sees "Reconnecting…" until the handover.

### Your own Linux server
`docker-compose.prod.yml` runs the app and its own Postgres, with the data in the volume `tien-len-prod_pgdata`.

1. Create `.env.prod` next to it (git ignores it) with `POSTGRES_PASSWORD=...`. Use only letters and digits, since it becomes part of a URL; `openssl rand -hex 24` makes a good one.
2. `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --wait`
3. The app is on `127.0.0.1:3200`, or the port in `APP_PORT`. Put an HTTPS reverse proxy (Caddy, nginx) in front. It must pass WebSocket upgrades and keep the `Host` header, or Socket.IO refuses the connection as cross-origin.

Changing `POSTGRES_PASSWORD` later does not change the password of an existing volume. Back up with `docker compose -f docker-compose.prod.yml --env-file .env.prod exec postgres pg_dump -U tienlen tienlen > backup.sql`.

## Rules (Southern Tiến Lên, default)
See [docs/rules.md](docs/rules.md).

## Bots
The host can fill empty seats with bots of three levels. A bot that takes the seat of a player who left is Medium.

- **Easy**: leads its lowest single and answers with its lowest play of the same kind. Never chops.
- **Medium**: splits its hand into as few plays as possible (keeps straights, double straights, pairs and triples together) and plays along that plan. It leads its lowest planned group, keeps 2s and chop combos for when an opponent has 3 or fewer cards (or when they let it finish), plays its strongest beat when an opponent is close to finishing, and passes rather than break a straight.
- **Hard**: thinks ahead with rollouts. It deals the unseen cards to the other seats at random many times, plays each of up to 12 candidate moves to the end of the game on every deal, and picks the move with the best average finish (within a 40 ms budget). In those playouts Easy bots play like Easy, and everyone else, humans included, plays like Medium. This stays fair because the deals are guesses made only from public information (card counts, cards played, who passed, bot level badges), never from the real hands.

**Fairness:** a bot decides only from public information and its own hand: the table play, who passed, card counts, the finish order, the cards already played and each bot's level badge. The server passes bots a `BotView` built from that, never the full game state, and a test checks it never holds another seat's cards.

Strength (`npm run bench:bots`, seeded 4-bot games, the strong bot's seat rotates; 25% is an even share):

| Pairing | 500 games | 1st place: strong bot | 1st place: each weak bot (avg) |
| --- | --- | --- | --- |
| hard vs 3 easy | seeds 1-500 | 79.0% | 7.0% |
| medium vs 3 easy | seeds 1-500 | 60.4% | 13.2% |
| hard vs 3 medium | seeds 1-500 | 37.2% | 20.9% |
| medium vs 3 hard | seeds 1-500 | 18.2% | 27.3% |

In the last row the single bot is the weaker one. Hard is clearly stronger than Medium, and beats Easy bots far more often than Medium does. The benchmark uses a fixed 40 deals per decision instead of the time budget, so its numbers are repeatable.

## Credits
- Card faces: "English pattern" deck by Dmitry Fomin, Wikimedia Commons, CC0 1.0.
- The patterned card back from "English_pattern_playing_cards_deck_PLUS.svg" (David Bellot, LGPL 2.1) is not used.
