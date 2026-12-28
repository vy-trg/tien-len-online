import { card, fullDeck, type Card } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import { decideAuto, decideSetTimer } from "./decide";
import { replay, type GameEvent } from "./events";

const cards = (text: string): Card[] => text.split(" ").map(card);
const lobby = (created: GameEvent = { type: "GameCreated", payload: {} }): GameEvent[] => [
  created,
  { type: "PlayerJoined", payload: { seat: 0, name: "A", tokenHash: "a" } },
  { type: "PlayerJoined", payload: { seat: 1, name: "B", tokenHash: "b" } },
];
const start: GameEvent = {
  type: "GameStarted",
  payload: {
    hands: [cards("KS 3S 3C 2H"), cards("4S 5S 6S")],
    leader: 0,
    requiredCard: card("3S"),
  },
};

describe("TimerSet", () => {
  it("replays: on in new rooms, absent in old logs, changed by the event", () => {
    const fresh = lobby({ type: "GameCreated", payload: { turnSeconds: 30 } });
    expect(replay(fresh).turnSeconds).toBe(30);
    expect(replay(lobby()).turnSeconds).toBeUndefined();
    expect(replay([...lobby(), { type: "TimerSet", payload: { seconds: 60 } }]).turnSeconds).toBe(
      60,
    );
    expect(
      replay([...fresh, { type: "TimerSet", payload: { seconds: null } }]).turnSeconds,
    ).toBeNull();
  });

  it("does not fit into a running game", () => {
    const log: GameEvent[] = [...lobby(), start, { type: "TimerSet", payload: { seconds: 60 } }];
    expect(() => replay(log)).toThrow(/TimerSet/);
  });

  it("is written only when it changes something", () => {
    const state = replay(lobby({ type: "GameCreated", payload: { turnSeconds: 30 } }));
    expect(decideSetTimer(state, 0, 30)).toEqual({ ok: true, events: [] });
    expect(decideSetTimer(replay(lobby()), 0, null)).toEqual({ ok: true, events: [] });
    expect(decideSetTimer(state, 0, 45)).toEqual({
      ok: true,
      events: [{ type: "TimerSet", payload: { seconds: 45 } }],
    });
  });
});

describe("decideAuto", () => {
  it("finishes the game when the lowest card is the last one", () => {
    const hands = [cards("3S"), fullDeck().slice(4, 6)];
    const state = replay([
      ...lobby(),
      { type: "GameStarted", payload: { hands, leader: 0, requiredCard: card("3S") } },
    ]);
    expect(decideAuto(state)).toEqual({
      ok: true,
      events: [
        { type: "Played", payload: { seat: 0, cards: cards("3S"), auto: true } },
        { type: "GameFinished", payload: { finishOrder: [0, 1] } },
      ],
    });
  });

  it("numbers the automatic plays of a seat, so the same card or pass twice is still news", () => {
    const log: GameEvent[] = [
      ...lobby(),
      start,
      { type: "Played", payload: { seat: 0, cards: cards("3S"), auto: true } },
      { type: "Passed", payload: { seat: 1, auto: true } },
      { type: "Played", payload: { seat: 0, cards: cards("3C"), auto: true } },
      { type: "Passed", payload: { seat: 1, auto: true } },
    ];
    expect(replay(log).autoMoves?.[1]).toEqual({ cards: null, count: 2 });
    expect(replay(log).autoMoves?.[0]).toEqual({ cards: cards("3C"), count: 2 });
  });
});
