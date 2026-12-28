import { beats, cardValue, classify, isChop } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import {
  BEAT_EXAMPLES,
  CHOP_EXAMPLES,
  CHOP_TABLE,
  CHOP_TARGETS,
  COMBO_EXAMPLES,
  MISTAKES,
  SUIT_EXAMPLE,
  type ChopTarget,
} from "./rulesExamples";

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

describe("quick rules examples", () => {
  it("shows one rank in all four suits, low to high", () => {
    const values = SUIT_EXAMPLE.map(cardValue);
    expect(new Set(SUIT_EXAMPLE.map((c) => c.rank)).size).toBe(1);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(values).toHaveLength(4);
  });

  it("the chop table lists exactly what each chop beats", () => {
    const targets = Object.keys(CHOP_TARGETS) as ChopTarget[];
    expect(CHOP_TABLE.map((r) => r.id)).toEqual(["threePairs", "four", "fourPairs", "fivePairs"]);
    for (const { id, by, chops } of CHOP_TABLE) {
      expect(typeOf(by.cards), id).toBe(by.type);
      for (const target of targets) {
        // Same kind against same kind is an ordinary "higher wins", said below the table.
        if (target === id) continue;
        const on = classify(CHOP_TARGETS[target].cards);
        expect(on.type, target).toBe(CHOP_TARGETS[target].type);
        expect(beats(on, classify(by.cards)), `${id} on ${target}`).toBe(chops.includes(target));
      }
    }
  });

  it("only 5 or more pairs in a row chop three 2s, and the full rules page shows it", () => {
    expect(CHOP_TABLE.filter((r) => r.chops.includes("tripleOfTwos")).map((r) => r.id)).toEqual([
      "fivePairs",
    ]);
    const example = CHOP_EXAMPLES.find((e) => e.on.type === "triple");
    expect(example?.on.cards.every((c) => c.rank === 15)).toBe(true);
    expect(example?.by.cards).toHaveLength(10);
  });

  it("a longer straight of higher cards does not beat a shorter one", () => {
    const { on, by } = MISTAKES.length;
    expect([typeOf(on.cards), typeOf(by.cards)]).toEqual(["straight", "straight"]);
    expect(by.cards.length).toBeGreaterThan(on.cards.length);
    expect(beats(classify(on.cards), classify(by.cards))).toBe(false);
  });

  it("a straight with a 2 in it is not a combination", () => {
    expect(MISTAKES.two.some((c) => c.rank === 15)).toBe(true);
    expect(typeOf(MISTAKES.two)).toBe("invalid");
  });

  it("four of a kind chops one 2 but not a pair of 2s", () => {
    const { on, by } = MISTAKES.four;
    expect([typeOf(on.cards), typeOf(by.cards)]).toEqual(["pair", "four"]);
    expect(on.cards.every((c) => c.rank === 15)).toBe(true);
    expect(beats(classify(on.cards), classify(by.cards))).toBe(false);
    expect(beats(classify(on.cards.slice(0, 1)), classify(by.cards))).toBe(true);
  });
});
