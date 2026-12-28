import { describe, expect, it } from "vitest";
import { cardValue, fullDeck, legalPlays } from "@tien-len/rules";
import { seededRandomInt } from "../../testing/prng";
import { chooseHardMove as choose, MAX_CANDIDATES, candidateMoves } from "./hard";
import { analyse } from "./medium";
import { hand, playOf, randomPositions, viewWith } from "./testkit";
import type { BotView } from "./view";

const chooseHardMove = (v: BotView) =>
  choose(v, { rand: seededRandomInt(1), maxSamples: 300, budgetMs: Infinity, now: () => 0 });

/** All four 2s are gone, so the A of hearts is the highest single still out there. */
const twosPlayed = hand("2S", "2C", "2D", "2H");

describe("chooseHardMove", () => {
  it("holding a boss and one other card, leads either (both always win)", () => {
    // 3,000 rollouts: 5S and AH each finish 1st 3,000 times.
    const v = viewWith(hand("5S", "AH"), { played: twosPlayed });
    expect([playOf("5S"), playOf("AH")]).toContainEqual(chooseHardMove(v));
  });

  it("keeps the boss to win the lead back when two weak groups are left", () => {
    const v = viewWith(hand("5S", "8C", "AH"), { played: twosPlayed });
    expect(chooseHardMove(v)).toEqual(playOf("5S"));
  });

  it("takes the round with its boss play when passing would lose the game", () => {
    // Every other card left beats the queens but not the A of hearts, and each opponent has 2.
    // 3,000 rollouts: AH finishes 1st 3,000 times, a pass (the only other move) never.
    const left = hand("KC", "KD", "KH", "AS", "AC", "AD");
    const mine = hand("QS", "QC", "AH");
    const held = [...left, ...mine].map(cardValue);
    const v = viewWith(mine, {
      table: hand("KS"),
      counts: [2, 2, 2],
      played: fullDeck().filter((c) => !held.includes(cardValue(c))),
    });
    expect(chooseHardMove(v)).toEqual(playOf("AH"));
  });

  it("does not count a card as a threat once it has been played", () => {
    // Without card counting the 2s could beat the A, so it would not be a boss play.
    const v = viewWith(hand("5S", "AH"));
    expect(chooseHardMove(v)).toEqual(playOf("5S"));
  });

  it("finishes when it can, and passes when nothing beats the table", () => {
    expect(chooseHardMove(viewWith(hand("5S", "5C")))).toEqual(playOf("5S", "5C"));
    expect(chooseHardMove(viewWith(hand("5S", "6C"), { table: hand("AS") }))).toEqual({
      type: "pass",
    });
  });

  it("makes the same move for the same seed", () => {
    for (const { view } of randomPositions(20)) {
      const move = () =>
        choose(view, { rand: seededRandomInt(7), maxSamples: 5, budgetMs: Infinity, now: () => 0 });
      expect(move()).toEqual(move());
    }
  });

  it("stops guessing once the budget is used, and still returns a legal move", () => {
    for (const { view } of randomPositions(100)) {
      for (const reads of [1, 2, 6]) {
        // A fake clock: the budget is used up at the given reading.
        let read = 0;
        let late = false;
        let guesses = 0;
        let guessedLate = false;
        const rand = seededRandomInt(1);
        const move = choose(view, {
          rand: (max) => {
            guesses++;
            guessedLate ||= late;
            return rand(max);
          },
          maxSamples: 1000,
          budgetMs: 40,
          now: () => {
            late = read++ >= reads;
            return late ? 41 : 0;
          },
        });
        expect(guessedLate).toBe(false);
        // If it had to think, it went on exactly until the reading that said stop.
        if (guesses > 0) expect(read).toBe(reads + 1);
        if (move.type === "pass") expect(view.table).not.toBeNull();
        else {
          const legal = legalPlays(view.hand, view.table?.combo ?? null, view.requiredCard);
          expect(legal).toContainEqual(move.cards);
        }
      }
    }
  });
});

describe("candidateMoves", () => {
  it("offers a chop and a pass on a 2", () => {
    const v = viewWith(hand("5S", "5C", "5D", "5H", "8S", "9D", "JC"), { table: hand("2D") });
    const moves = candidateMoves(analyse(v));
    expect(moves).toContainEqual(playOf("5S", "5C", "5D", "5H"));
    expect(moves).toContainEqual({ type: "pass" });
  });

  it("offers 5 pairs in a row and a pass on three 2s", () => {
    const five = ["4S", "4C", "5S", "5C", "6S", "6C", "7S", "7C", "8S", "8C"];
    const v = viewWith(hand(...five, "10D", "QH"), { table: hand("2S", "2C", "2D") });
    const moves = candidateMoves(analyse(v));
    expect(moves).toHaveLength(2);
    expect(moves).toContainEqual(playOf(...five));
    expect(moves).toContainEqual({ type: "pass" });
  });

  it("keeps at most MAX_CANDIDATES moves, with a pass whenever there is a table", () => {
    for (const { view } of randomPositions(200)) {
      const moves = candidateMoves(analyse(view));
      expect(moves.length).toBeGreaterThan(0);
      expect(moves.length).toBeLessThanOrEqual(MAX_CANDIDATES);
      expect(moves.some((m) => m.type === "pass")).toBe(view.table !== null);
    }
  });
});
