import { card, startLaterGame, type Card } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import { replay, type GameEvent } from "./events";
import { viewFor } from "./view";

const cards = (text: string): Card[] => text.split(" ").map(card);

/** Seat 0 leads, then 3, 2, 1. */
const HANDS = ["3S 7S 9S KS", "4S 8S JS AS", "5S 5C QS QC", "6S 6C 10S 2S"].map(cards);

function log(...events: GameEvent[]): GameEvent[] {
  const { whoseTurn } = startLaterGame(HANDS, [0]);
  return [
    { type: "GameCreated", payload: {} },
    ...HANDS.map((_, seat): GameEvent => ({
      type: "PlayerJoined",
      payload: { seat, name: `P${seat}`, tokenHash: `h${seat}` },
    })),
    {
      type: "GameStarted",
      payload: { hands: HANDS, leader: whoseTurn, requiredCard: card("3S") },
    },
    ...events,
  ];
}

const play = (seat: number, text: string): GameEvent => ({
  type: "Played",
  payload: { seat, cards: cards(text) },
});
const pass = (seat: number): GameEvent => ({ type: "Passed", payload: { seat } });
const leave = (seat: number): GameEvent => ({
  type: "PlayerLeft",
  payload: { seat, phase: "playing" },
});

const roundOf = (...events: GameEvent[]) => viewFor(replay(log(...events)), 1).round;

describe("the earlier plays of the round", () => {
  it("come oldest first, without the play on the table and without who made them", () => {
    expect(roundOf()).toEqual([]);
    expect(roundOf(play(0, "3S"))).toEqual([]);
    expect(roundOf(play(0, "3S"), play(3, "6S"), play(2, "QS"))).toEqual([
      cards("3S"),
      cards("6S"),
    ]);
  });

  it("stay when someone passes", () => {
    expect(roundOf(play(0, "3S"), play(3, "6S"), pass(2))).toEqual([cards("3S")]);
  });

  it("are gone when the round ends, and the next round starts empty", () => {
    const over = [play(0, "3S"), play(3, "6S"), pass(2), pass(1), pass(0)];
    expect(roundOf(...over)).toEqual([]);
    expect(roundOf(...over, play(3, "10S"))).toEqual([]);
  });

  it("are gone when a player leaving ends the round, and stay when it goes on", () => {
    const plays = [play(0, "3S"), play(3, "6S"), pass(2)];
    expect(roundOf(...plays, leave(1))).toEqual([cards("3S")]);
    expect(roundOf(...plays, pass(1), leave(0))).toEqual([]);
  });

  it("are the only cards the server sends besides the own hand and the table", () => {
    const state = replay(log(play(0, "3S"), play(3, "6S"), pass(2), pass(1), pass(0)));
    const view = viewFor(state, 1);
    expect(view).not.toHaveProperty("played");
    expect(JSON.stringify(view)).not.toContain(JSON.stringify(card("3S")));
  });
});
