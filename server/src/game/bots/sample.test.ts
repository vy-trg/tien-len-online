import { describe, expect, it } from "vitest";
import { card, cardValue, compareCards } from "@tien-len/rules";
import { seededRandomInt } from "../../testing/prng";
import { sampleHands, unseenCards } from "./sample";
import { hand, randomPositions, viewWith } from "./testkit";

describe("sampleHands", () => {
  it("deals every opponent their card count from unseen cards only, for 2 to 4 players", () => {
    for (const seats of [2, 3, 4]) {
      for (const [i, { view }] of randomPositions(50, seats).entries()) {
        const hands = sampleHands(view, seededRandomInt(i));
        expect(hands.map((h) => h.length)).toEqual(view.cardCounts);
        expect(hands[view.seat]).toEqual(view.hand);

        const unseen = new Set(unseenCards(view).map(cardValue));
        const dealt = hands.flatMap((h, s) => (s === view.seat ? [] : h.map(cardValue)));
        expect(new Set(dealt).size).toBe(dealt.length);
        expect(dealt.every((v) => unseen.has(v))).toBe(true);
      }
    }
  });

  it("gives an opponent who passed on a single no higher card, except maybe a 2", () => {
    const table = hand("QS");
    const view = { ...viewWith(hand("3S", "4C"), { table, counts: [10, 4, 10] }), passed: [2] };
    let twos = 0;
    for (let seed = 0; seed < 100; seed++) {
      const passer = sampleHands(view, seededRandomInt(seed))[2] ?? [];
      const higher = passer.filter((c) => compareCards(c, card("QS")) > 0);
      expect(higher.every((c) => c.rank === 15)).toBe(true);
      twos += higher.length;
    }
    // Bots and people hold 2s back, so a pass says nothing about them.
    expect(twos).toBeGreaterThan(0);
  });

  it("falls back to an unconstrained deal when no deal fits the passes", () => {
    const table = hand("3C");
    const view = { ...viewWith(hand("3S"), { table, counts: [13, 13, 13] }), passed: [2, 3] };
    expect(sampleHands(view, seededRandomInt(1)).map((h) => h.length)).toEqual([1, 13, 13, 13]);
  });
});
