import { card, type Card } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import { replay, type GameEvent } from "./events";
import { viewFor } from "./view";

const cards = (text: string): Card[] => text.split(" ").map(card);
const play = (seat: number, text: string): GameEvent => ({
  type: "Played",
  payload: { seat, cards: cards(text) },
});
const pass = (seat: number): GameEvent => ({ type: "Passed", payload: { seat } });
const finish = (...finishOrder: number[]): GameEvent => ({
  type: "GameFinished",
  payload: { finishOrder },
});
const start = (hands: string[], leader: number, required: string | null): GameEvent => ({
  type: "GameStarted",
  payload: { hands: hands.map(cards), leader, requiredCard: required ? card(required) : null },
});
const lobby = (n: number): GameEvent[] => [
  { type: "GameCreated", payload: {} },
  ...Array.from({ length: n }, (_, seat): GameEvent => ({
    type: "PlayerJoined",
    payload: { seat, name: `P${seat}`, tokenHash: `h${seat}` },
  })),
];
const scores = (events: GameEvent[]) => viewFor(replay(events), 0).players.map((p) => p.score);

// Turns run counter-clockwise: 0, 3, 2, 1.
const fourPlayers: GameEvent[] = [
  ...lobby(4),
  start(["3S", "6S 7S", "5S", "4S"], 0, "3S"),
  play(0, "3S"),
  play(3, "4S"),
  play(2, "5S"),
  finish(0, 3, 2, 1),
];
const twoPlayers: GameEvent[] = [
  ...lobby(2),
  start(["3S", "4S 5S"], 0, "3S"),
  play(0, "3S"),
  finish(0, 1),
];

describe("room scoreboard", () => {
  it("starts at 0 and does not move before the game is finished", () => {
    expect(scores(lobby(3))).toEqual([0, 0, 0]);
    expect(scores(fourPlayers.slice(0, -1))).toEqual([0, 0, 0, 0]);
  });

  it("gives +3 / +1 / -1 / -3 with four players", () => {
    expect(scores(fourPlayers)).toEqual([3, -3, -1, 1]);
  });

  it("gives +3 / 0 / -3 with three players", () => {
    const events = [
      ...lobby(3),
      start(["3S", "5S 6S", "4S"], 0, "3S"),
      play(0, "3S"),
      play(2, "4S"),
      finish(0, 2, 1),
    ];
    expect(scores(events)).toEqual([3, -3, 0]);
  });

  it("gives +3 / -3 with two players and adds up over games", () => {
    expect(scores(twoPlayers)).toEqual([3, -3]);
    const second = [
      ...twoPlayers,
      start(["8S 9S", "10S JS"], 0, null),
      play(0, "8S"),
      play(1, "10S"),
      pass(0),
      play(1, "JS"),
      finish(1, 0),
    ];
    expect(scores(second)).toEqual([0, 0]);
  });

  it("keeps the score of a player who left, and starts the replacing bot at 0", () => {
    const left: GameEvent[] = [
      ...twoPlayers,
      { type: "PlayerLeft", payload: { seat: 1, phase: "finished" } },
    ];
    expect(scores(left)).toEqual([3, -3]);
    const bot: GameEvent = { type: "PlayerJoined", payload: { seat: 1, name: "Bot 1", bot: true } };
    expect(scores([...left, bot])).toEqual([3, 0]);
  });
});

describe("stats of the current game", () => {
  // Seat 0 leads a 2, seat 1 chops it, seat 0 chops back.
  const chopping: GameEvent[] = [
    ...lobby(2),
    start(["2S 9S 9C 9D 9H KS 3S", "5S 5C 5D 5H 7S 8S"], 0, "3S"),
    play(0, "3S"),
    play(1, "7S"),
    play(0, "2S"),
    play(1, "5S 5C 5D 5H"),
    play(0, "9S 9C 9D 9H"),
  ];
  const stats = (events: GameEvent[], seat: number) => viewFor(replay(events), seat).myStats;

  it("counts a chop and a stacked chop, each for the player who made it", () => {
    expect(stats(chopping, 0)).toEqual({ roundsWon: 0, chops: 1 });
    expect(stats(chopping, 1)).toEqual({ roundsWon: 0, chops: 1 });
    expect(viewFor(replay(chopping), 0).table?.chop).toBe(true);
    expect(viewFor(replay(chopping.slice(0, -2)), 0).table?.chop).toBe(false);
  });

  it("does not count four of a kind over a led four of a kind", () => {
    const events = [
      ...lobby(2),
      start(["3S 3C 3D 3H 4S", "5S 5C 5D 5H 7S"], 0, "3S"),
      play(0, "3S 3C 3D 3H"),
      play(1, "5S 5C 5D 5H"),
    ];
    expect(stats(events, 1)).toEqual({ roundsWon: 0, chops: 0 });
  });

  it("gives the round to the last player to play, including the final round", () => {
    const passed = [...chopping, pass(1)];
    expect(stats(passed, 0)?.roundsWon).toBe(1);
    const over = [...passed, play(0, "KS"), finish(0, 1)];
    expect(stats(over, 0)).toEqual({ roundsWon: 2, chops: 1 });
    expect(stats(over, 1)).toEqual({ roundsWon: 0, chops: 1 });
    expect(viewFor(replay(over), 0).players.map((p) => p.cardCount)).toEqual([0, 1]);
  });

  it("gives the round to a play nobody is left to answer", () => {
    // 0 goes out, 3 passes, 2 passes, and 1 plays: everyone else is out or has passed.
    const events = [
      ...lobby(4),
      start(["3S", "9S 10S", "4C 5C", "4S 5S"], 0, "3S"),
      play(0, "3S"),
      pass(3),
      pass(2),
      play(1, "9S"),
    ];
    expect(replay(events).game?.table).toBeNull();
    expect(stats(events, 1)?.roundsWon).toBe(1);
    expect(stats(events, 0)?.roundsWon).toBe(0);
  });

  it("starts again from zero in the next game", () => {
    const events = [...chopping, pass(1), play(0, "KS"), finish(0, 1)];
    const next = [...events, start(["8S 9S", "10S JS"], 0, null)];
    expect(stats(next, 0)).toEqual({ roundsWon: 0, chops: 0 });
  });
});

describe("gameId", () => {
  it("is stable during a game and changes with every game in the room", () => {
    const id = (events: GameEvent[]) => viewFor(replay(events), 0, [], "room").gameId;
    expect(id(twoPlayers)).toBe(id(twoPlayers.slice(0, -1)));
    expect(id([...twoPlayers, start(["8S", "9S"], 0, null)])).not.toBe(id(twoPlayers));
  });
});
