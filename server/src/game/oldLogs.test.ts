import { readFileSync } from "node:fs";
import { card, type Card } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import { replay, type GameEvent, type RoomState } from "./events";
import { viewFor } from "./view";

const cards = (text: string): Card[] => text.split(" ").map(card);

// Recorded with the code before 5 or more pairs could chop three 2s. Do not regenerate.
const recorded = JSON.parse(
  readFileSync(new URL("./fixtures/logs-before-five-pairs-chop.json", import.meta.url), "utf8"),
) as { events: GameEvent[]; state: RoomState }[];

// Recorded with the code before people could leave during a game. Do not regenerate.
const takeovers = JSON.parse(
  readFileSync(new URL("./fixtures/logs-with-bot-takeover.json", import.meta.url), "utf8"),
) as { events: GameEvent[]; state: RoomState }[];

describe("event logs in which a bot took the seat of a player who left between games", () => {
  it("replay to the state they had then", () => {
    expect(takeovers.map(({ state }) => state.players.length)).toEqual([3, 4, 2]);
    for (const { events, state } of takeovers) {
      const left = events.findIndex((e) => e.type === "PlayerLeft");
      expect(events[left + 1]).toMatchObject({ type: "PlayerJoined", payload: { bot: true } });
      expect(replay(events)).toEqual({ ...state, round: [] });
    }
  });
});

describe("event logs and the five-pair chop", () => {
  it("replays logs written before the rule to the state they had then", () => {
    expect(recorded).toHaveLength(2);
    for (const { events, state } of recorded) {
      const triples = events.filter(
        (e) =>
          e.type === "Played" &&
          e.payload.cards.length === 3 &&
          e.payload.cards.every((c) => c.rank === 15),
      );
      expect(triples).toHaveLength(1);
      expect(replay(events)).toEqual({ ...state, round: [] });
    }
  });

  it("replays a chop of three 2s and a stacked chop, each counted for its player", () => {
    const play = (seat: number, text: string): GameEvent => ({
      type: "Played",
      payload: { seat, cards: cards(text) },
    });
    const five = "4S 4C 5S 5C 6S 6C 7S 7C 8S 8C";
    const stronger = "4D 4H 5D 5H 6D 6H 7D 7H 8D 8H";
    const log: GameEvent[] = [
      { type: "GameCreated", payload: {} },
      { type: "PlayerJoined", payload: { seat: 0, name: "A", tokenHash: "a" } },
      { type: "PlayerJoined", payload: { seat: 1, name: "B", tokenHash: "b" } },
      { type: "PlayerJoined", payload: { seat: 2, name: "C", tokenHash: "c" } },
      {
        type: "GameStarted",
        payload: {
          hands: [cards("3S 2S 2C 2D KS"), cards(`${stronger} KD`), cards(`${five} KC`)],
          leader: 0,
          requiredCard: card("3S"),
        },
      },
      play(0, "3S"),
      { type: "Passed", payload: { seat: 2 } },
      { type: "Passed", payload: { seat: 1 } },
      play(0, "2S 2C 2D"),
      play(2, five),
      play(1, stronger),
    ];
    const state = replay(log);
    expect(state.stats.map((s) => s.chops)).toEqual([0, 1, 1]);
    expect(viewFor(state, 0).table?.chop).toBe(true);
  });
});
