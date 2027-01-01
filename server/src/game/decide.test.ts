import { describe, expect, it } from "vitest";
import { replay, applyEvent, type GameEvent, type RoomState } from "./events";
import { decideJoin, decidePass, decidePlay, decideStart } from "./decide";
import { seededRandomInt } from "../testing/prng";

const lobby = (n: number): RoomState =>
  replay([
    { type: "GameCreated", payload: {} },
    ...Array.from({ length: n }, (_, i): GameEvent => ({
      type: "PlayerJoined",
      payload: { seat: i, name: `P${i}`, tokenHash: "h" },
    })),
  ]);

const events = (d: ReturnType<typeof decideStart>): GameEvent[] => {
  if (!d.ok) throw new Error(d.code);
  return d.events;
};

describe("decide", () => {
  it("join: assigns the next seat, ROOM_FULL at 4, waits after the start", () => {
    const d = decideJoin(lobby(2), "Z", "hash");
    expect(d).toEqual({
      ok: true,
      events: [{ type: "PlayerJoined", payload: { seat: 2, name: "Z", tokenHash: "hash" } }],
    });
    expect(decideJoin(lobby(4), "Z", "h")).toEqual({ ok: false, code: "ROOM_FULL" });
    const started = events(decideStart(lobby(2), 0, seededRandomInt(1))).reduce(
      applyEvent,
      lobby(2),
    );
    expect(decideJoin(started, "Z", "h")).toEqual({
      ok: true,
      events: [{ type: "WaiterJoined", payload: { id: 0, name: "Z", tokenHash: "h" } }],
    });
  });

  it("start: host only, 2..4 players, only once", () => {
    expect(decideStart(lobby(3), 1)).toEqual({ ok: false, code: "NOT_HOST" });
    expect(decideStart(lobby(1), 0)).toEqual({ ok: false, code: "NOT_ENOUGH_PLAYERS" });
    const ok = decideStart(lobby(3), 0, seededRandomInt(5));
    expect(ok.ok).toBe(true);
    const started = events(ok).reduce(applyEvent, lobby(3));
    expect(started.game?.hands.map((h) => h.length)).toEqual([13, 13, 13]);
    expect(decideStart(started, 0)).toEqual({ ok: false, code: "GAME_ALREADY_STARTED" });
  });

  it("play/pass: GAME_NOT_PLAYING in the lobby, rules reason codes otherwise", () => {
    expect(decidePass(lobby(2), 0)).toEqual({ ok: false, code: "GAME_NOT_PLAYING" });
    expect(decidePlay(lobby(2), 0, [])).toEqual({ ok: false, code: "GAME_NOT_PLAYING" });
    const s = events(decideStart(lobby(4), 0, seededRandomInt(9))).reduce(applyEvent, lobby(4));
    const leader = s.game?.whoseTurn as number;
    const other = (leader + 1) % 4;
    expect(decidePass(s, leader)).toEqual({ ok: false, code: "CANNOT_PASS_WHEN_LEADING" });
    expect(decidePass(s, other)).toEqual({ ok: false, code: "NOT_YOUR_TURN" });
    const wrong = s.game?.hands[leader]?.find((c) => c !== s.game?.requiredCard);
    expect(decidePlay(s, leader, [wrong as never])).toEqual({
      ok: false,
      code: "MUST_INCLUDE_REQUIRED_CARD",
    });
    expect(decidePlay(s, leader, [s.game?.requiredCard as never]).ok).toBe(true);
  });

  it("play: the move that empties the last hand also emits GameFinished", () => {
    const base = lobby(2);
    const g = events(decideStart(base, 0, seededRandomInt(2))).reduce(applyEvent, base);
    const seat = g.game?.whoseTurn as number;
    const card = g.game?.requiredCard as never;
    const rigged: RoomState = {
      ...g,
      game: {
        ...(g.game as NonNullable<RoomState["game"]>),
        hands: g.game?.hands.map((h, i) => (i === seat ? [card] : h.slice(0, 1))) as never,
        isFirstGameFirstPlay: false,
        requiredCard: null,
        finished: [],
      },
    };
    const d = decidePlay(rigged, seat, [card]);
    expect(d.ok && d.events.map((e) => e.type)).toEqual(["Played", "GameFinished"]);
  });
});
