import { describe, expect, test } from "vitest";
import { card, fullDeck } from "./cards";
import { firstGameLeader, laterGameLeader } from "./leader";

const hand = (text: string) => text.split(" ").map(card);

describe("firstGameLeader: seat holding the lowest dealt card", () => {
  test("4 players: 3S is dealt, its holder leads", () => {
    const hands = [hand("4S 5S"), hand("3C 9H"), hand("3S KH"), hand("3D 3H")];
    expect(firstGameLeader(hands)).toEqual({ seat: 2, requiredCard: card("3S") });
  });

  test("3 players: 3S set aside, 3C is the lowest dealt", () => {
    const hands = [hand("4S 5S"), hand("3D 9H"), hand("3C KH")];
    expect(firstGameLeader(hands)).toEqual({ seat: 2, requiredCard: card("3C") });
  });

  test("2 players: neither holds a 3, lowest card is a 5", () => {
    const hands = [hand("6S 9S"), hand("5D 2H")];
    expect(firstGameLeader(hands)).toEqual({ seat: 1, requiredCard: card("5D") });
  });

  test("2 players: lowest card can be 3S as well", () => {
    const hands = [hand("3S 9S"), hand("5D 2H")];
    expect(firstGameLeader(hands)).toEqual({ seat: 0, requiredCard: card("3S") });
  });

  test("works with a full 4x13 deal", () => {
    const deck = fullDeck();
    const hands = [0, 1, 2, 3].map((s) => deck.filter((_, i) => i % 4 === s));
    expect(firstGameLeader(hands)).toEqual({ seat: 0, requiredCard: card("3S") });
  });
});

describe("laterGameLeader: previous winner leads", () => {
  test.each([
    [[2, 0, 3, 1], 2],
    [[0, 1], 0],
    [[1, 2, 0], 1],
  ])("finish order %j -> seat %i", (order, seat) => {
    expect(laterGameLeader(order)).toBe(seat);
  });
});
