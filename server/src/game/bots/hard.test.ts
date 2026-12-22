import { describe, expect, it } from "vitest";
import { fullDeck, type Card } from "@tien-len/rules";
import { chooseHardMove, fewestRounds } from "./hard";
import { hand, playOf, viewWith } from "./testkit";

/** All four 2s are gone, so the A of hearts is the highest single still out there. */
const twosPlayed = hand("2S", "2C", "2D", "2H");

describe("chooseHardMove", () => {
  it("leads a boss play first when only one other group is left", () => {
    const v = viewWith(hand("5S", "AH"), { played: twosPlayed });
    expect(chooseHardMove(v)).toEqual(playOf("AH"));
  });

  it("keeps the boss to win the lead back when two weak groups are left", () => {
    const v = viewWith(hand("5S", "8C", "AH"), { played: twosPlayed });
    expect(chooseHardMove(v)).toEqual(playOf("5S"));
  });

  it("answers with a boss play to win the round", () => {
    const v = viewWith(hand("4S", "6C", "9D", "JC", "QS", "AH", "8C"), {
      table: hand("10S"),
      played: twosPlayed,
    });
    expect(chooseHardMove(v)).toEqual(playOf("AH"));
  });

  it("does not count a card as a threat once it has been played", () => {
    // Without card counting the 2s could beat the A, so it would not be a boss play.
    const v = viewWith(hand("5S", "AH"));
    expect(chooseHardMove(v)).toEqual(playOf("5S"));
  });
});

describe("fewestRounds", () => {
  const unseenWithout = (...known: Card[][]) => {
    const gone = new Set(known.flat().map((c) => c.rank * 4 + c.suit));
    return fullDeck().filter((c) => !gone.has(c.rank * 4 + c.suit));
  };

  it("finds the order that finishes in the fewest rounds with 5 or fewer cards", () => {
    const mine = hand("8S", "9C", "10D", "AH", "AD");
    const r = fewestRounds(mine, unseenWithout(mine, twosPlayed), 13, performance.now() + 50);
    // The pair of aces is a boss play and the straight is not: aces first, then finish.
    expect(r.rounds).toBe(1);
    expect(r.order.map((g) => g.length)).toEqual([2, 3]);
  });

  it("needs an extra round for every weak group but the last", () => {
    const mine = hand("4S", "7C", "JD");
    const r = fewestRounds(mine, unseenWithout(mine), 13, performance.now() + 50);
    expect(r.rounds).toBe(3);
  });
});
