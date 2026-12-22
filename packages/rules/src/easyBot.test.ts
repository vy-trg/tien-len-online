import { describe, expect, it } from "vitest";
import { card, type Card } from "./cards";
import { classify, type ValidCombo } from "./combos";
import { chooseEasyMove } from "./easyBot";

const hand = (...texts: string[]): Card[] => texts.map(card);
const on = (...texts: string[]) => ({ combo: classify(hand(...texts)) as ValidCombo });

describe("chooseEasyMove", () => {
  it("needs only the hand, the table and the required card", () => {
    expect(chooseEasyMove({ hand: hand("9H", "4S"), table: null, requiredCard: null })).toEqual({
      type: "play",
      cards: hand("4S"),
    });
    expect(
      chooseEasyMove({ hand: hand("3S", "3C"), table: null, requiredCard: card("3C") }),
    ).toEqual({ type: "play", cards: hand("3C") });
  });

  it("answers with the same type and passes instead of chopping", () => {
    expect(chooseEasyMove({ hand: hand("5S", "9H"), table: on("8S"), requiredCard: null })).toEqual(
      { type: "play", cards: hand("9H") },
    );
    expect(
      chooseEasyMove({
        hand: hand("5S", "5C", "5D", "5H"),
        table: on("2S"),
        requiredCard: null,
      }),
    ).toEqual({ type: "pass" });
  });
});
