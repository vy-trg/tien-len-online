import { describe, expect, test } from "vitest";
import { type Card, cardValue, fullDeck } from "./cards";
import { classify } from "./combos";
import { applyAction, isGameOver, startFirstGame, type Action, type GameState } from "./round";

// Small seeded PRNG so a failing deal can be reproduced.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deal(players: number, rand: () => number): Card[][] {
  const deck = fullDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j] as Card, deck[i] as Card];
  }
  return Array.from({ length: players }, (_, p) => deck.slice(p * 13, p * 13 + 13));
}

/** Random guesses: singles, same-rank groups and a random subset, most of which are illegal. */
function candidates(hand: readonly Card[], rand: () => number): Card[][] {
  const out: Card[][] = hand.map((c) => [c]);
  const byRank = new Map<number, Card[]>();
  for (const c of hand) byRank.set(c.rank, [...(byRank.get(c.rank) ?? []), c]);
  for (const group of byRank.values()) {
    for (let size = 2; size <= group.length; size++) out.push(group.slice(0, size));
  }
  const size = 1 + Math.floor(rand() * Math.min(hand.length, 8));
  out.push([...hand].sort(() => rand() - 0.5).slice(0, size));
  // A run of distinct ranks, to exercise straights.
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  for (let i = 0; i + 2 < ranks.length; i++) {
    const run = ranks.slice(i).filter((r, k) => r === (ranks[i] as number) + k);
    if (run.length >= 3) out.push(run.map((r) => (byRank.get(r) as Card[])[0] as Card));
  }
  return out;
}

describe("property: every play the reducer accepts is a valid combo", () => {
  test("1,000 random deals played to the end", () => {
    const rand = mulberry32(2024);
    let accepted = 0;
    let chopsOrPairs = 0;

    for (let game = 0; game < 1000; game++) {
      const players = 2 + (game % 3);
      let state: GameState = startFirstGame(deal(players, rand));
      const total = state.hands.reduce((n, h) => n + h.length, 0);

      for (let step = 0; step < 2000 && !isGameOver(state); step++) {
        const seat = state.whoseTurn;
        const hand = state.hands[seat] as readonly Card[];
        const options = candidates(hand, rand);
        let action: Action | undefined;
        let next: GameState | undefined;

        // Try a few random plays, then fall back to a pass, then to a safe lead.
        for (let attempt = 0; attempt < 6 && !next; attempt++) {
          const cards = options[Math.floor(rand() * options.length)] as Card[];
          const tryAction: Action = { type: "play", seat, cards };
          const r = applyAction(state, tryAction);
          if (r.ok) {
            action = tryAction;
            next = r.state;
          }
        }
        if (!next) {
          const r = applyAction(state, { type: "pass", seat });
          if (r.ok) next = r.state;
          else {
            const required = state.requiredCard;
            const lead: Action = { type: "play", seat, cards: [required ?? (hand[0] as Card)] };
            const r2 = applyAction(state, lead);
            expect(r2.ok, `stuck at game ${game}`).toBe(true);
            if (r2.ok) {
              action = lead;
              next = r2.state;
            }
          }
        }

        if (action?.type === "play") {
          accepted++;
          expect(classify(action.cards).type, `game ${game} step ${step}`).not.toBe("invalid");
          if (action.cards.length > 1) chopsOrPairs++;
          const left = (next as GameState).hands[seat] as readonly Card[];
          expect(left.length).toBe(hand.length - action.cards.length);
          const played = new Set(action.cards.map(cardValue));
          expect(left.some((c) => played.has(cardValue(c)))).toBe(false);
        }
        state = next as GameState;
      }

      expect(isGameOver(state), `game ${game} did not finish`).toBe(true);
      expect([...state.finished].sort()).toEqual(Array.from({ length: players }, (_, i) => i));
      expect(state.hands.reduce((n, h) => n + h.length, 0)).toBeLessThan(total);
    }
    expect(accepted).toBeGreaterThan(5000);
    expect(chopsOrPairs).toBeGreaterThan(500);
  });
});
