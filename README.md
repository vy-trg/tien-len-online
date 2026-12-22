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
  S->>DB: load active games and their events
  DB-->>S: events 0..n
  S->>S: replay into rooms, schedule bots
  S->>S: start listening
  P->>S: room:rejoin (seat token)
  S-->>P: the same state
```

On startup the server recovers every room with an event in the last 30 minutes, including rooms on the Results screen. Lobbies and games idle for longer, and rooms every human has left, get a `GameAbandoned` event and are not loaded again. Only the sha256 of a seat token is in the log; the token itself stays on the player's phone.

If the database cannot be reached at startup, the server exits instead of starting without its rooms.

**Limitation:** this assumes one server process. If an old and a new server overlap (a zero-downtime deploy), the new one can hold an outdated copy of a room, and moves there fail with `CONFLICT` until the server is restarted.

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
