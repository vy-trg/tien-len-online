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

## Rules (Southern Tiến Lên, default)
See [docs/rules.md](docs/rules.md).

## Bots
The host can fill empty seats with bots of three levels. A bot that takes the seat of a player who left is Medium.

- **Easy**: leads its lowest single and answers with its lowest play of the same kind. Never chops.
- **Medium**: splits its hand into as few plays as possible (keeps straights, double straights, pairs and triples together) and plays along that plan. It leads its lowest planned group, keeps 2s and chop combos for when an opponent has 3 or fewer cards (or when they let it finish), plays its strongest beat when an opponent is close to finishing, and passes rather than break a straight.
- **Hard**: everything Medium does, plus card counting. It tracks which cards are still unseen and prefers "boss" plays nothing unseen can beat, to win rounds and lead again. With 5 or fewer cards it searches its own possible splits for the order that finishes in the fewest rounds (within a 50 ms budget).

**Fairness:** a bot decides only from public information and its own hand: the table play, who passed, card counts, the finish order and the cards already played. The server passes bots a `BotView` built from that, never the full game state, and a test checks it never holds another seat's cards.

Strength (`npm run bench:bots`, seeded 4-bot games, the strong bot's seat rotates; 25% is an even share):

| Pairing | 500 games | 1st place: strong bot | 1st place: each weak bot (avg) |
| --- | --- | --- | --- |
| hard vs 3 easy | seeds 1-500 | 59.0% | 13.7% |
| medium vs 3 easy | seeds 1-500 | 60.4% | 13.2% |
| hard vs 3 medium | seeds 1-500 | 26.0% | 24.7% |

Hard is clearly stronger than Easy, but only slightly stronger than Medium so far.

## Credits
- Card faces: "English pattern" deck by Dmitry Fomin, Wikimedia Commons, CC0 1.0.
- The patterned card back from "English_pattern_playing_cards_deck_PLUS.svg" (David Bellot, LGPL 2.1) is not used.
