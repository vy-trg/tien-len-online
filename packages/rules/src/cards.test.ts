import { describe, expect, test } from "vitest";
import { card, cardValue, compareCards, fullDeck } from "./cards";

describe("card() parser", () => {
  test.each([
    ["3S", 3, 0],
    ["10H", 10, 3],
    ["JC", 11, 1],
    ["QD", 12, 2],
    ["KH", 13, 3],
    ["AS", 14, 0],
    ["2H", 15, 3],
  ])("%s -> rank %i suit %i", (text, rank, suit) => {
    expect(card(text)).toEqual({ rank, suit });
  });

  test.each(["", "3", "1S", "16S", "3X", "ZS"])("rejects %j", (text) => {
    expect(() => card(text)).toThrow();
  });
});

describe("compareCards", () => {
  test.each([
    ["3S", "3C", -1], // suit: spades < clubs
    ["3C", "3D", -1], // clubs < diamonds
    ["3D", "3H", -1], // diamonds < hearts
    ["3H", "4S", -1], // rank beats suit
    ["AH", "2S", -1], // 2 is the highest rank
    ["2H", "2S", 1],
    ["KD", "KD", 0],
  ])("%s vs %s = %i", (a, b, sign) => {
    expect(Math.sign(compareCards(card(a), card(b)))).toBe(sign);
  });
});

describe("cardValue", () => {
  test("is strictly increasing across the whole ordering", () => {
    const sorted = [...fullDeck()].sort(compareCards).map(cardValue);
    expect(new Set(sorted).size).toBe(52);
    expect(sorted).toEqual([...sorted].sort((a, b) => a - b));
  });

  test("3S is the lowest and 2H the highest", () => {
    const sorted = [...fullDeck()].sort(compareCards);
    expect(sorted[0]).toEqual(card("3S"));
    expect(sorted[51]).toEqual(card("2H"));
  });
});

describe("fullDeck", () => {
  test("has 52 unique cards", () => {
    const deck = fullDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck.map(cardValue)).size).toBe(52);
  });
});
