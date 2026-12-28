import { describe, expect, test } from "vitest";
import { card } from "./cards";
import { isChop } from "./chop";
import { classify, type ValidCombo } from "./combos";

const combo = (text: string) => classify(text.split(" ").map(card)) as ValidCombo;

const THREE_PAIR = "3S 3C 4D 4H 5S 5C";
const THREE_PAIR_HIGH = "6S 6C 7D 7H 8S 8C";
const FOUR_PAIR = "3S 3C 4D 4H 5S 5C 6D 6H";
const FOUR_PAIR_HIGH = "7S 7C 8D 8H 9S 9C 10D 10H";
const FIVE_PAIR = `${FOUR_PAIR} 7S 7H`;
const FIVE_PAIR_HIGH = "4S 4C 5D 5H 6S 6C 7D 7H 8S 8C";
const SIX_PAIR = `${FIVE_PAIR} 8S 8H`;
const FOUR = "5S 5C 5D 5H";
const FOUR_HIGH = "9S 9C 9D 9H";

describe("isChop(tablePlay, tableWasChop, play)", () => {
  test.each([
    // table, tableWasChop, play, expected
    ["2S", false, THREE_PAIR, true],
    ["2S", false, FOUR, true],
    ["2S", false, FOUR_PAIR, true],
    ["2S 2C", false, FOUR_PAIR, true],
    ["2S 2C", false, FOUR, false], // does not beat a pair of 2s
    ["2S 2C", false, THREE_PAIR, false],
    ["2S 2C 2D", false, THREE_PAIR, false],
    ["2S 2C 2D", false, FOUR, false],
    ["2S 2C 2D", false, FOUR_PAIR, false],
    ["2S 2C 2D", false, FIVE_PAIR, true],
    ["2S 2C 2D", false, SIX_PAIR, true],
    ["AS AC AD", false, FIVE_PAIR, false], // does not beat a triple of aces
    ["2S", false, "2H", false], // a higher 2 is an ordinary beat
    ["2S 2C", false, "2D 2H", false],
    ["AH", false, FOUR, false], // does not beat an ace
    // Stacked: the table play was itself a chop.
    [THREE_PAIR, true, THREE_PAIR_HIGH, true],
    [THREE_PAIR, true, FOUR, true],
    [THREE_PAIR, true, FOUR_PAIR_HIGH, true],
    [FOUR, true, FOUR_HIGH, true],
    [FOUR, true, FOUR_PAIR, true],
    [FOUR_PAIR, true, FOUR_PAIR_HIGH, true],
    // ...on three 2s: only a stronger double straight chops it again.
    [FIVE_PAIR, true, FIVE_PAIR_HIGH, true],
    [FIVE_PAIR, true, SIX_PAIR, true],
    [FIVE_PAIR_HIGH, true, FIVE_PAIR, false],
    [FIVE_PAIR, true, FOUR_PAIR_HIGH, false],
    [FIVE_PAIR, true, FOUR_HIGH, false],
    [FOUR_HIGH, true, FOUR, false], // does not beat it
    // The same plays when the table play was led, not a chop.
    [THREE_PAIR, false, THREE_PAIR_HIGH, false],
    [FOUR, false, FOUR_HIGH, false],
    [FOUR_PAIR, false, FOUR_PAIR_HIGH, false],
    [FOUR, false, FOUR_PAIR_HIGH, false],
    [THREE_PAIR, false, FOUR, false],
  ])("%s (chop: %s) <- %s = %s", (table, wasChop, play, expected) => {
    expect(isChop(combo(table), wasChop, combo(play))).toBe(expected);
  });

  test("leading is never a chop", () => {
    expect(isChop(null, false, combo(FOUR))).toBe(false);
  });
});
