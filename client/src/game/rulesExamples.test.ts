import { beats, classify, isChop } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import { BEAT_EXAMPLES, CHOP_EXAMPLES, COMBO_EXAMPLES } from "./rulesExamples";

const typeOf = (cards: Parameters<typeof classify>[0]) => classify(cards).type;

describe("rules page examples", () => {
  it("each combination is classified as the type it claims, and all six types are shown", () => {
    for (const { type, cards } of COMBO_EXAMPLES) expect(typeOf(cards), type).toBe(type);
    expect(COMBO_EXAMPLES.map((e) => e.type)).toEqual([
      "single",
      "pair",
      "triple",
      "four",
      "straight",
      "doubleStraight",
    ]);
  });

  it("each beating example really beats, without being a chop", () => {
    for (const { on, by } of BEAT_EXAMPLES) {
      expect(typeOf(on.cards)).toBe(on.type);
      expect(typeOf(by.cards)).toBe(by.type);
      expect(on.type).toBe(by.type);
      expect(beats(classify(on.cards), classify(by.cards))).toBe(true);
    }
  });

  it("each chop example really chops", () => {
    for (const { on, by, onIsChop } of CHOP_EXAMPLES) {
      const [table, play] = [classify(on.cards), classify(by.cards)];
      expect(table.type).toBe(on.type);
      expect(play.type).toBe(by.type);
      if (table.type === "invalid" || play.type === "invalid") throw new Error("invalid example");
      expect(isChop(table, onIsChop, play)).toBe(true);
    }
  });
});
