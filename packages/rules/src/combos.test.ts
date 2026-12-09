import { describe, expect, test } from "vitest";
import { card } from "./cards";
import { classify } from "./combos";

const cards = (text: string) => text.split(" ").map(card);

describe("classify: valid combos", () => {
  test.each([
    ["3S", "single", 1, "3S"],
    ["2H", "single", 1, "2H"],
    ["7C 7H", "pair", 2, "7H"],
    ["KD KS", "pair", 2, "KD"],
    ["2S 2C", "pair", 2, "2C"],
    ["9S 9C 9D", "triple", 3, "9D"],
    ["2S 2C 2H", "triple", 3, "2H"],
    ["5S 5C 5D 5H", "four", 4, "5H"],
    ["2S 2C 2D 2H", "four", 4, "2H"],
    ["3S 4C 5D", "straight", 3, "5D"],
    ["5D 3S 4C", "straight", 3, "5D"], // order of input does not matter
    ["QS KC AH", "straight", 3, "AH"], // Q-K-A is valid
    ["10S JC QD KH AS", "straight", 5, "AS"],
    ["3S 4C 5D 6H 7S 8C 9D 10H JS QC KD AH", "straight", 12, "AH"],
    ["3S 3C 4D 4H 5S 5C", "doubleStraight", 6, "5C"],
    ["3S 3C 4D 4H 5S 5H", "doubleStraight", 6, "5H"], // high = highest card of highest pair
    ["QS QC KD KH AS AC", "doubleStraight", 6, "AC"],
    ["3S 3C 4D 4H 5S 5C 6D 6H", "doubleStraight", 8, "6H"],
  ])("%s is %s", (text, type, length, high) => {
    expect(classify(cards(text))).toEqual({ type, length, high: card(high) });
  });
});

describe("classify: invalid", () => {
  test.each([
    ["empty", ""],
    ["two different ranks", "3S 4S"],
    ["pair with one duplicated card", "3S 3S"],
    ["triple with a different card", "3S 3C 4D"],
    ["three of a kind with duplicate", "3S 3S 3C"],
    ["four cards, three equal", "3S 3C 3D 4H"],
    ["straight of only 2 cards", "3S 4C"],
    ["gap in straight", "3S 4C 6D"],
    ["K-A-2 straight", "KS AC 2D"],
    ["Q-K-A-2 straight", "QS KC AD 2H"],
    ["A-2-3 wrap-around", "AS 2C 3D"],
    ["straight with 2 at the bottom", "2S 3C 4D"],
    ["straight with a repeated rank", "3S 4C 4D 5H"],
    ["two pairs only (not 3 pairs)", "3S 3C 4D 4H"],
    ["pairs with a gap", "3S 3C 4D 4H 6S 6C"],
    ["double straight containing 2s", "KS KC AD AH 2S 2C"],
    ["double straight with an odd card", "3S 3C 4D 4H 5S 6C"],
    ["three of a kind chain", "3S 3C 3D 4S 4C 4D"],
    ["duplicate card inside double straight", "3S 3S 4D 4H 5S 5C"],
  ])("%s", (_name, text) => {
    const input = text === "" ? [] : cards(text);
    expect(classify(input)).toEqual({ type: "invalid" });
  });
});
