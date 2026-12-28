import { describe, expect, test } from "vitest";
import { card } from "./cards";
import { beats } from "./beats";
import { classify, type Combo } from "./combos";

const combo = (text: string): Combo => classify(text.split(" ").map(card));
const check = (current: string, candidate: string) => beats(combo(current), combo(candidate));

const THREE_PAIR = "3S 3C 4D 4H 5S 5C";
const THREE_PAIR_HIGH = "6S 6C 7D 7H 8S 8C";
const FOUR_PAIR = "3S 3C 4D 4H 5S 5C 6D 6H";
const FOUR_PAIR_HIGH = "7S 7C 8D 8H 9S 9C 10D 10H";
const FIVE_PAIR_LOW = "3S 3C 4D 4H 5S 5C 6D 6H 7S 7H";
const SIX_PAIR = `${FIVE_PAIR_LOW} 8S 8H`;
const FOUR_KIND = "5S 5C 5D 5H";
const FOUR_KIND_HIGH = "9S 9C 9D 9H";

describe("normal rule: higher by rank, then suit", () => {
  test.each([
    ["3S", "3C", true],
    ["3H", "4S", true],
    ["4S", "3H", false],
    ["3C", "3C", false],
    ["AH", "2S", true],
    ["7S 7C", "7D 7H", true], // pair: suit of the highest card decides
    ["7D 7H", "7S 7C", false],
    ["7S 7H", "8S 8C", true],
    ["5S 5C 5D", "6S 6C 6D", true],
    ["6S 6C 6D", "5S 5C 5D", false],
    ["3S 4C 5D", "4S 5C 6D", true],
    ["3S 4C 5H", "3C 4D 5D", false], // 5D < 5H
    ["3S 4C 5S", "3C 4D 5C", true], // 5C > 5S
    ["3S 4C 5D 6H", "4S 5C 6D 7H", true],
    [FOUR_KIND, FOUR_KIND_HIGH, true],
    [FOUR_KIND_HIGH, FOUR_KIND, false],
  ])("%s <- %s = %s", (current, candidate, expected) => {
    expect(check(current, candidate)).toBe(expected);
  });
});

describe("normal rule: type and length must match", () => {
  test.each([
    ["3S", "4S 4C"], // single vs pair
    ["3S 3C", "4S 4C 4D"], // pair vs triple
    ["3S 4C 5D", "4S 5C 6D 7H"], // straight length 3 vs 4
    ["3S 4C 5D", "6S 6C 6D"], // straight vs triple
    ["3S 3C 3D", "4S 5C 6D"], // triple vs straight
    ["3S 3C", "3D 4H"], // pair vs invalid
  ])("%s cannot be beaten by %s", (current, candidate) => {
    expect(check(current, candidate)).toBe(false);
  });

  test("invalid combos never beat or get beaten", () => {
    expect(check("3S", "3C 4D")).toBe(false);
    expect(check("3S 4D", "5C")).toBe(false);
  });
});

describe("double straights compare by the highest card of the highest pair", () => {
  test.each([
    [THREE_PAIR, THREE_PAIR_HIGH, true],
    [THREE_PAIR_HIGH, THREE_PAIR, false],
    ["3S 3C 4D 4H 5S 5C", "3D 3H 4D 4H 5D 5H", true], // 5H > 5C
    ["3D 3H 4D 4H 5D 5H", "3S 3C 4S 4C 5S 5C", false],
    [FOUR_PAIR, FOUR_PAIR_HIGH, true],
    [FOUR_PAIR_HIGH, FOUR_PAIR, false],
  ])("%s <- %s = %s", (current, candidate, expected) => {
    expect(check(current, candidate)).toBe(expected);
  });
});

describe("chops: allowed", () => {
  test.each([
    ["single 2 <- four of a kind", "2S", FOUR_KIND],
    ["single 2 <- 3-pair double straight", "2H", THREE_PAIR],
    ["single 2 <- 4-pair double straight", "2H", FOUR_PAIR],
    ["pair of 2s <- 4-pair double straight", "2S 2C", FOUR_PAIR],
    ["pair of 2s <- 5-pair double straight", "2D 2H", FIVE_PAIR_LOW],
    ["triple of 2s <- 5-pair double straight", "2C 2D 2H", FIVE_PAIR_LOW],
    ["triple of 2s <- 6-pair double straight", "2C 2D 2H", SIX_PAIR],
    ["four of a kind <- 4-pair double straight", FOUR_KIND_HIGH, FOUR_PAIR],
    ["3-pair double straight <- four of a kind", THREE_PAIR_HIGH, FOUR_KIND],
    ["3-pair double straight <- 4-pair double straight", THREE_PAIR_HIGH, FOUR_PAIR],
    ["4-pair <- longer 5-pair even when lower", FOUR_PAIR_HIGH, FIVE_PAIR_LOW],
    ["four of a kind 2s <- 4-pair double straight", "2S 2C 2D 2H", FOUR_PAIR],
  ])("%s", (_name, current, candidate) => {
    expect(check(current, candidate)).toBe(true);
  });

  test("chops stack: a chopped 2 can be chopped again by a stronger chop", () => {
    // 2 was chopped by a 3-pair double straight; next player holds four of a kind
    expect(check(THREE_PAIR, FOUR_KIND)).toBe(true);
    expect(check(THREE_PAIR, FOUR_PAIR)).toBe(true);
    // ...and again: four of a kind chopped by a 4-pair double straight
    expect(check(FOUR_KIND, FOUR_PAIR)).toBe(true);
  });
});

describe("chops: NOT allowed", () => {
  test.each([
    ["four of a kind cannot beat a pair of 2s", "2S 2C", FOUR_KIND],
    ["3-pair double straight cannot beat a pair of 2s", "2S 2C", THREE_PAIR],
    ["3-pair double straight cannot beat a triple of 2s", "2S 2C 2D", THREE_PAIR],
    ["four of a kind cannot beat a triple of 2s", "2S 2C 2D", FOUR_KIND],
    ["4-pair double straight cannot beat a triple of 2s", "2S 2C 2D", FOUR_PAIR],
    ["3-pair cannot beat four of a kind", FOUR_KIND, THREE_PAIR_HIGH],
    ["3-pair cannot beat a 4-pair", FOUR_PAIR, THREE_PAIR_HIGH],
    ["four of a kind cannot beat a 4-pair", FOUR_PAIR, FOUR_KIND_HIGH],
    ["a lower 3-pair cannot beat a higher 3-pair", THREE_PAIR_HIGH, THREE_PAIR],
    ["a lower four of a kind cannot beat a higher one", FOUR_KIND_HIGH, FOUR_KIND],
    ["a shorter 4-pair cannot beat a 5-pair", FIVE_PAIR_LOW, FOUR_PAIR_HIGH],
    ["a straight cannot chop a 2", "2S", "3S 4C 5D"],
    ["a triple cannot chop a 2", "2S", "9S 9C 9D"],
    ["a pair cannot chop a 2", "2S", "9S 9C"],
    ["a 2 cannot be chopped as a lower single", "2H", "2S"],
    ["four of a kind does not chop a plain high single", "AH", FOUR_KIND],
    ["3-pair does not chop a plain high single", "AH", THREE_PAIR],
    ["3-pair does not chop an ace-high pair", "AS AH", THREE_PAIR],
    ["four of a kind does not chop an ace-high pair", "AS AH", FOUR_KIND],
    ["4-pair does not chop a plain ace-high pair", "AS AH", FOUR_PAIR],
    ["5-pair does not chop a plain triple of aces", "AS AC AD", FIVE_PAIR_LOW],
    ["4-pair does not chop a straight", "3S 4C 5D", FOUR_PAIR],
  ])("%s", (_name, current, candidate) => {
    expect(check(current, candidate)).toBe(false);
  });
});
