import { nextSeat } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import { fitRound, positionOf } from "./seats";

describe("where the players sit", () => {
  it.each([
    [2, ["top"]],
    [3, ["right", "left"]],
    [4, ["right", "top", "left"]],
  ])("%i players: in turn order after me", (players, expected) => {
    for (let me = 0; me < players; me++) {
      const order = expected.map((_, turns) => {
        let seat = me;
        for (let i = 0; i <= turns; i++) seat = nextSeat(seat, players);
        return positionOf(seat, me, players);
      });
      expect(order).toEqual(expected);
      expect(positionOf(me, me, players)).toBe("me");
    }
  });
});

describe("fitRound", () => {
  it("draws the earlier plays large while there is room, and smaller as they add up", () => {
    const few = fitRound([2, 2], 200, 90);
    const many = fitRound([2, 2, 2, 2, 2, 2], 100, 90);
    expect(few).toEqual({ cardWidth: 30, skip: 0 });
    expect(many.skip).toBe(0);
    expect(many.cardWidth).toBeLessThan(30);
  });

  it("leaves out the oldest plays when even the smallest cards do not fit", () => {
    const { cardWidth, skip } = fitRound(Array(30).fill(1), 90, 60);
    expect(cardWidth).toBe(16);
    expect(skip).toBeGreaterThan(0);
    expect(skip).toBeLessThan(30);
  });

  it("breaks a play that is longer than a row", () => {
    expect(fitRound([10], 90, 60).skip).toBe(0);
  });
});
