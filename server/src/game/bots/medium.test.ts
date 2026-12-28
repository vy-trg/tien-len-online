import { describe, expect, it } from "vitest";
import { card } from "@tien-len/rules";
import { chooseMediumMove } from "./medium";
import { hand, playOf, viewWith } from "./testkit";

const pass = { type: "pass" };

describe("chooseMediumMove", () => {
  it("leads the lowest planned group, not just the lowest single", () => {
    const v = viewWith(hand("3S", "4C", "5D", "9H", "9S", "KD"));
    expect(chooseMediumMove(v)).toEqual(playOf("3S", "4C", "5D"));
  });

  it("leads with the required card inside its planned group", () => {
    const v = viewWith(hand("3S", "4C", "5D", "9H", "KD"), { requiredCard: card("3S") });
    expect(chooseMediumMove(v)).toEqual(playOf("3S", "4C", "5D"));
  });

  it("keeps a straight together and answers with a planned single instead", () => {
    const v = viewWith(hand("5C", "6D", "7H", "KD"), { table: hand("6S") });
    expect(chooseMediumMove(v)).toEqual(playOf("KD"));
  });

  it("passes rather than break a straight when nobody is close to finishing", () => {
    const v = viewWith(hand("5C", "6D", "7H", "3S"), { table: hand("6S") });
    expect(chooseMediumMove(v)).toEqual(pass);
  });

  it("breaks the straight with its strongest beat when an opponent has 3 or fewer cards", () => {
    const v = viewWith(hand("5C", "6D", "7H", "3S"), { table: hand("6S"), counts: [10, 2, 10] });
    expect(chooseMediumMove(v)).toEqual(playOf("7H"));
  });

  it("holds a four of a kind against a 2 when nobody is close to finishing", () => {
    const v = viewWith(hand("5S", "5C", "5D", "5H", "8S", "9D", "JC"), { table: hand("2D") });
    expect(chooseMediumMove(v)).toEqual(pass);
  });

  it("chops a 2 when an opponent is about to finish", () => {
    const v = viewWith(hand("5S", "5C", "5D", "5H", "8S", "9D", "JC"), {
      table: hand("2D"),
      counts: [3, 10, 10],
    });
    expect(chooseMediumMove(v)).toEqual(playOf("5S", "5C", "5D", "5H"));
  });

  it("chops when that lets it finish", () => {
    const v = viewWith(hand("5S", "5C", "5D", "5H"), { table: hand("2D") });
    expect(chooseMediumMove(v)).toEqual(playOf("5S", "5C", "5D", "5H"));
  });

  describe("on three 2s, holding 5 pairs in a row", () => {
    const FIVE_PAIRS = ["4S", "4C", "5S", "5C", "6S", "6C", "7S", "7C", "8S", "8C"];
    const table = hand("2S", "2C", "2D");

    it("holds the chop when nobody is close to finishing", () => {
      const v = viewWith(hand(...FIVE_PAIRS, "10D", "QH"), { table });
      expect(chooseMediumMove(v)).toEqual(pass);
    });

    it("chops when an opponent is about to finish", () => {
      const v = viewWith(hand(...FIVE_PAIRS, "10D", "QH"), { table, counts: [3, 10, 10] });
      expect(chooseMediumMove(v)).toEqual(playOf(...FIVE_PAIRS));
    });

    it("chops when that lets it finish", () => {
      expect(chooseMediumMove(viewWith(hand(...FIVE_PAIRS), { table }))).toEqual(
        playOf(...FIVE_PAIRS),
      );
    });
  });

  it("holds its 2 against a single while nobody is close", () => {
    const v = viewWith(hand("2H", "4S", "6C", "8D", "10H"), { table: hand("AS") });
    expect(chooseMediumMove(v)).toEqual(pass);
  });

  it("leads a pair rather than a single when an opponent has one card", () => {
    const v = viewWith(hand("4S", "6C", "6D"), { counts: [1, 10, 10] });
    expect(chooseMediumMove(v)).toEqual(playOf("6C", "6D"));
  });
});
