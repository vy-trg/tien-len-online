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

## Credits
- Card faces: "English pattern" deck by Dmitry Fomin, Wikimedia Commons, CC0 1.0.
- The patterned card back from "English_pattern_playing_cards_deck_PLUS.svg" (David Bellot, LGPL 2.1) is not used.
