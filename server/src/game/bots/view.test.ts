import { describe, expect, it } from "vitest";
import { cardValue, fullDeck } from "@tien-len/rules";
import { applyEvent, replay, type GameEvent, type RoomState } from "../events";
import { decidePlay } from "../decide";
import { deal } from "../deal";
import { shuffle } from "../shuffle";
import { seededRandomInt } from "../../testing/prng";
import { chooseEasyMove } from "./easy";
import { toBotView } from "./view";

function startedRoom(seed: number): RoomState {
  const { hands } = deal(shuffle(fullDeck(), seededRandomInt(seed)), 4);
  const events: GameEvent[] = [
    { type: "GameCreated", payload: {} },
    { type: "PlayerJoined", payload: { seat: 0, name: "A", tokenHash: "x" } },
    ...[1, 2, 3].map((seat): GameEvent => ({
      type: "PlayerJoined",
      payload: { seat, name: `Bot ${seat}`, bot: true, difficulty: "hard" },
    })),
  ];
  const lobby = replay(events);
  const leader = hands.findIndex((h) => h.some((c) => c.rank === 3 && c.suit === 0));
  return applyEvent(lobby, {
    type: "GameStarted",
    payload: { hands, leader, requiredCard: { rank: 3, suit: 0 } },
  });
}

describe("toBotView", () => {
  it("never contains another seat's cards, at any point of a game", () => {
    for (let seed = 1; seed <= 20; seed++) {
      let room = startedRoom(seed);
      for (let step = 0; step < 30 && room.phase === "playing"; step++) {
        for (let seat = 0; seat < 4; seat++) {
          const view = toBotView(room, seat);
          const text = JSON.stringify(view);
          const visible = new Set(
            [...view.hand, ...view.played, ...(view.table?.cards ?? [])].map(cardValue),
          );
          room.game!.hands.forEach((other, s) => {
            if (s === seat) return;
            for (const c of other) {
              expect(visible.has(cardValue(c))).toBe(false);
              expect(text).not.toContain(JSON.stringify(c));
            }
          });
          expect(Object.keys(view).sort()).toEqual(
            [
              "cardCounts",
              "finished",
              "hand",
              "left",
              "levels",
              "passed",
              "played",
              "requiredCard",
              "seat",
              "seats",
              "table",
            ].sort(),
          );
        }
        const seat = room.game!.whoseTurn;
        const move = chooseEasyMove(toBotView(room, seat));
        const d =
          move.type === "play"
            ? decidePlay(room, seat, move.cards)
            : ({ ok: true, events: [{ type: "Passed", payload: { seat } }] } as const);
        if (!d.ok) throw new Error(d.code);
        room = d.events.reduce(applyEvent, room);
      }
    }
  });

  it("knows who left, but not how many cards they had", () => {
    const room = startedRoom(1);
    const viewer = [1, 2, 3].find((s) => s !== room.game!.whoseTurn)!;
    const view = toBotView(
      applyEvent(room, { type: "PlayerLeft", payload: { seat: 0, phase: "playing" } }),
      viewer,
    );
    expect(view.left).toEqual([0]);
    expect(view.cardCounts).toEqual([0, 13, 13, 13]);
  });

  it("knows the public level of every bot, and only that a human is a human", () => {
    expect(toBotView(startedRoom(1), 2).levels).toEqual([null, "hard", "hard", "hard"]);
  });

  it("lists every card played this game, and card counts for every seat", () => {
    let room = startedRoom(3);
    const seat = room.game!.whoseTurn;
    const move = chooseEasyMove(toBotView(room, seat));
    if (move.type !== "play") throw new Error("leader must play");
    const d = decidePlay(room, seat, move.cards);
    if (!d.ok) throw new Error(d.code);
    room = d.events.reduce(applyEvent, room);
    const view = toBotView(room, (seat + 1) % 4);
    expect(view.played).toEqual(move.cards);
    expect(view.cardCounts[seat]).toBe(13 - move.cards.length);
  });
});
