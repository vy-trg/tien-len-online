import { describe, expect, it } from "vitest";
import type { StateView } from "../protocol";
import { cards, player, viewOf } from "../testing/view";
import { changesBetween, ticksLeft, type Changes } from "./changes";

const names = (prev: StateView, next: StateView) => {
  const changes = changesBetween(prev, next);
  return (Object.keys(changes) as (keyof Changes)[]).filter((key) => changes[key]);
};
const lobby = viewOf({ phase: "lobby", gameId: "room:0", whoseTurn: null, hand: [] });
const table = (text: string, seat = 1, chop = false) => ({ seat, cards: cards(text), chop });
const lan = viewOf({ whoseTurn: 1 });
const over = (finishOrder: number[], more: Partial<StateView> = {}) =>
  viewOf({ phase: "finished", whoseTurn: null, finishOrder, ...more });

describe("changesBetween", () => {
  it("a new game is dealt, and I may have the first turn", () => {
    expect(names(lobby, viewOf())).toEqual(["deal", "turn"]);
    expect(names(over([1, 0, 2, 3]), viewOf({ gameId: "room:2", whoseTurn: 1 }))).toEqual(["deal"]);
  });

  it("a player who left does not hide the deal, a game in progress is not dealt", () => {
    const players = [player(0), player(1, { left: true, cardCount: 0 }), player(2)];
    expect(names(lobby, viewOf({ players, whoseTurn: 2 }))).toEqual(["deal"]);
    const later = [player(0), player(1, { cardCount: 9 }), player(2)];
    expect(names(lobby, viewOf({ players: later, whoseTurn: 2 }))).toEqual([]);
  });

  it("tells a play from a chop", () => {
    expect(names(lan, viewOf({ whoseTurn: 2, table: table("9H") }))).toEqual(["play"]);
    const two = viewOf({ whoseTurn: 1, table: table("2H", 0) });
    const chop = table("5S 5C 5D 5H", 1, true);
    expect(names(two, viewOf({ whoseTurn: 0, table: chop }))).toEqual(["chop", "turn"]);
  });

  it("the round ends when the table is cleared", () => {
    const before = viewOf({ whoseTurn: 1, table: table("9H", 0) });
    expect(names(before, viewOf({ whoseTurn: 0 }))).toEqual(["clear", "turn"]);
    expect(names(before, viewOf({ whoseTurn: 2 }))).toEqual(["clear"]);
  });

  it("only what still holds counts when views in between are missing", () => {
    const mine = viewOf({ table: table("9H") });
    // I passed, the round ended, Lan led again and it is my turn once more.
    expect(names(mine, viewOf({ table: table("4H") }))).toEqual(["play", "turn"]);
  });

  it("nothing happened when only a pause, a pass or a connection changed", () => {
    const mine = viewOf({ table: table("9H") });
    expect(names(mine, viewOf({ table: table("9H"), disconnected: [2] }))).toEqual([]);
    expect(names(mine, { ...mine, pause: { seat: 1, remainingMs: 9 }, turn: 4 })).toEqual([]);
    const other = viewOf({ whoseTurn: 1, table: table("9H", 0) });
    expect(names(other, { ...other, whoseTurn: 2, passed: [1] })).toEqual([]);
  });

  it("the last play of a game still counts, a game that a leaver ended has none", () => {
    const last = table("9H", 0);
    expect(names(viewOf(), over([0, 1, 2, 3], { table: last }))).toEqual(["play", "win"]);
    expect(names(lan, over([1, 0, 2, 3], { table: table("9H") }))).toEqual(["play"]);
    expect(names(lan, over([0, 2, 3, 1]))).toEqual(["win"]);
  });

  it("winning the match counts without the first place, and only once per game", () => {
    const match = { target: 10, points: [11, 9], lastGame: [2, 3], winner: 0 } as const;
    const won = over([1, 0, 2, 3], { match });
    expect(names(lan, won)).toEqual(["win"]);
    expect(names(won, { ...won, disconnected: [1] })).toEqual([]);
  });
});

describe("ticksLeft", () => {
  it("has one tick for each of the last 5 seconds that is still to come", () => {
    expect(ticksLeft(30_000)[0]).toEqual({ second: 5, inMs: 25_000 });
    expect(ticksLeft(30_000)).toHaveLength(5);
    expect(ticksLeft(2600)).toEqual([
      { second: 2, inMs: 600 },
      { second: 1, inMs: 1600 },
    ]);
    expect(ticksLeft(0)).toEqual([]);
  });
});
