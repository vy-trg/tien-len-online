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
- **The clock stops** while no human is connected, those who wait for the next game included, and goes on with at least 10 seconds. After a restart the current turn gets its full time. Bots and practice games have no timer.
- **Pause:** any human with cards can pause, 3 times per game, with or without a timer. Only they can resume. It also ends by itself after 5 minutes, or 30 seconds after they disconnect. Then the turn goes on with the time that was left, at least 10 seconds.
- **A pause is only in memory.** A restart ends it and resets the number of pauses used.
- **Rollback:** a server version from before the timer cannot replay a log with a `TimerSet` event. It skips those rooms on startup; other rooms are fine.

## The table
Your own seat is at the bottom, the next player in turn on your right. With two players the other one is at the top; with three they are left and right. A player who leaves keeps the seat, marked "Left", until the game ends.

- **Direction:** the table is landscape. On a phone held upright, CSS turns it a quarter clockwise. A button switches that phone to portrait and back; the choice stays on the phone. A phone held sideways is always landscape and has no button. Tablets (touch screens with a shorter side of 600px or more) follow how they are held. Computers are always landscape.
- **One `Stage` component** turns the table and everything opened from it: dialogs, the rules, toasts and the results. Home, the lobby and the tutorial stay upright. Styles on the stage use container units (`cqw`, `cqh`), because viewport units and media queries do not know about the turn.
- **Earlier plays of the round** stay on the table, small and without names, until the round ends. The server sends only those (`round` in the state), never a list of all played cards. If they do not fit even at the smallest size, the oldest are left out.
- **Nothing moves during a game:** the hint line, the seats and the buttons have fixed places, and a pause or a lost connection is shown in the place of the hint line, so it covers no cards.
- **Sizes:** on computers the whole table grows with the window. The cards in the hand and on the table are sized from the room they have (`tableCardWidths`). Below 320px of height, as on a phone held sideways with the browser's bars showing, the circles go beside the names and the level of a bot is hidden.

## Joining at any time
Friends can join with the code, the link or the QR code whenever the room is open.

- **In the lobby** they get a seat at once. If bots took the last seats, the bot added last makes room.
- **During a game and on the Results screen** they wait and are dealt in from the next game with 0 points, also inside a match. The running game does not change: they have an id, not a seat number.
- **Four people are a full room**, counting those who wait and not those who left. Bots never make it full.
- **When the next game starts**, free seats go first, in the order people came. After that each newcomer replaces a bot: the one the host chose on the Results screen (`room:pickBot`), or else the bot added last. Everyone sees the choice.
- **What they are sent** is `WaitingView` in the `waiting` event. It has no field for cards.
- **If everyone with a seat leaves**, the first connected person who waits becomes host and the bots finish the game. Otherwise nobody who waits becomes host, also not while the host is offline.
- **In the event log:** `WaiterJoined`, `WaiterLeft`, `BotPicked`, and `GameStarted.seats` with `{ waiting: id }` for who came in. If nobody from the last game plays on, the lowest card leads, without having to be played.
- **The QR code** holds the same link as Share. It is made in the browser with [uqr](https://github.com/unjs/uqr) and drawn as an SVG. A code made on `localhost` cannot be opened by a phone; use the network address that Vite prints.
- **Rollback:** a server version from before this cannot replay a log with these events. It skips those rooms on startup; other rooms are fine.

### Coming back after leaving
- The browser keeps the seat tokens of the 5 rooms it left last, apart from the session, and sends the matching one with `room:join`. Only that token counts, never the name. An unknown one joins with 0 points.
- Replay remembers who left (`former` in the room state): the token hash, the room score and the match points. It works them out from the events that were always there, so older logs have them too. The join event says whom it `restores`.
- The game they left stays lost for them, and its points are included when it ends. Match points are gone after `MatchSet` or a new match.
- A token restores one place once. If it is used again while that person is in the room (a second tab, or an answer that got lost), the newest connection gets the same place and another token (`TokenReplaced`).

## Leaving
Home always offers a way out. The seat token stops opening the seat at once, and nobody plays for the player who left.

- **During a game, with cards left**, the player is out at once and takes the last place still free, so a later leaver finishes above an earlier one. Their cards stay hidden, and so does how many there were. **Already out of cards**, they keep their place.
- **The game goes on** without them (`leaveGame` in `packages/rules`, a pure function). If it was their turn, the next player acts with a full clock; otherwise the turn and its time do not change. With one player left, the game ends.
- **The next game** is for the players who are still in the room, with the points for that number of players. Seats are numbered again. On the Results screen the host can add bots, up to four players; a game needs two.
- **The room:** the host role moves to the lowest-numbered connected person, the leaver's pause ends, and the others are told. When the last human leaves, those who wait included, the room closes.
- **In the event log:** `PlayerLeft` with the room's `phase`, followed by `GameFinished` if that ended the game. `GameStarted` lists the `seats` that play on if someone left. In older logs a bot takes the seat of a player who left between games; those still replay.
- **Rollback:** a server version from before this cannot replay a log in which someone left mid-game, a bot was added on the Results screen, or a game started with fewer players. It skips those rooms on startup; other rooms are fine.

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
The host can fill empty seats with bots of three levels, in the lobby and on the Results screen.

- **Easy**: leads its lowest single and answers with its lowest play of the same kind. Never chops.
- **Medium**: splits its hand into as few plays as possible (keeps straights, double straights, pairs and triples together) and plays along that plan. It leads its lowest planned group, keeps 2s and chop combos for when an opponent has 3 or fewer cards (or when they let it finish), plays its strongest beat when an opponent is close to finishing, and passes rather than break a straight.
- **Hard**: thinks ahead with rollouts. It deals the unseen cards to the other seats at random many times, plays each of up to 12 candidate moves to the end of the game on every deal, and picks the move with the best average finish (within a 40 ms budget). In those playouts Easy bots play like Easy, and everyone else, humans included, plays like Medium. This stays fair because the deals are guesses made only from public information (card counts, cards played, who passed, bot level badges), never from the real hands.

**Fairness:** a bot decides only from public information and its own hand: the table play, who passed, who left, card counts, the finish order, the cards already played and each bot's level badge. The server passes bots a `BotView` built from that, never the full game state, and a test checks it never holds another seat's cards.

Strength (`npm run bench:bots`, seeded 4-bot games, the strong bot's seat rotates; 25% is an even share):

| Pairing | 500 games | 1st place: strong bot | 1st place: each weak bot (avg) |
| --- | --- | --- | --- |
| hard vs 3 easy | seeds 1-500 | 79.0% | 7.0% |
| medium vs 3 easy | seeds 1-500 | 60.4% | 13.2% |
| hard vs 3 medium | seeds 1-500 | 37.2% | 20.9% |
| medium vs 3 hard | seeds 1-500 | 18.2% | 27.3% |

In the last row the single bot is the weaker one. Hard is clearly stronger than Medium, and beats Easy bots far more often than Medium does. The benchmark uses a fixed 40 deals per decision instead of the time budget, so its numbers are repeatable.

## Credits
- QR codes: [uqr](https://github.com/unjs/uqr) by Anthony Fu, based on code by Project Nayuki, MIT. "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.
- Card faces: "English pattern" deck by Dmitry Fomin, Wikimedia Commons, CC0 1.0.
- Card back: a lotus made for this app (`client/public/cards/back.svg`).
- The patterned card back from "English_pattern_playing_cards_deck_PLUS.svg" (David Bellot, LGPL 2.1) is not used.
