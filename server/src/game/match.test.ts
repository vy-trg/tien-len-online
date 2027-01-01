import { card } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import { decideJoin, decideLeave, decideRestart, decideSetMatch } from "./decide";
import { applyEvent, replay, type GameEvent, type RoomState } from "./events";
import { gamePoints, matchWinner } from "./match";
import { viewFor } from "./view";

const lobby = (n: number, ...more: GameEvent[]): RoomState =>
  replay([
    { type: "GameCreated", payload: {} },
    ...Array.from({ length: n }, (_, seat): GameEvent => ({
      type: "PlayerJoined",
      payload: { seat, name: `P${seat}`, tokenHash: `h${seat}` },
    })),
    ...more,
  ]);
const matchOn: GameEvent = { type: "MatchSet", payload: { target: 10 } };
const matchOff: GameEvent = { type: "MatchSet", payload: { target: null } };
const matchRoom = (n: number) => lobby(n, matchOn);

const deal = (state: RoomState): RoomState =>
  applyEvent(state, {
    type: "GameStarted",
    payload: {
      hands: ["3S", "4S", "5S", "6S"].slice(0, state.players.length).map((c) => [card(c)]),
      leader: state.game?.finished[0] ?? 0,
      requiredCard: state.phase === "lobby" ? card("3S") : null,
    },
  });
/** Ends the running game in this order, without playing the cards. */
const end = (state: RoomState, finishOrder: number[]): RoomState =>
  applyEvent(
    { ...state, game: { ...state.game!, finished: finishOrder } },
    { type: "GameFinished", payload: { finishOrder } },
  );
const games = (state: RoomState, ...orders: number[][]): RoomState =>
  orders.reduce((s, order) => end(deal(s), order), state);
const apply = (state: RoomState, events: GameEvent[]) => events.reduce(applyEvent, state);
/** Play again, without the players who left. */
const again = (state: RoomState): RoomState => {
  const decision = decideRestart(state, state.host);
  if (!decision.ok) throw new Error(decision.code);
  return apply(state, decision.events);
};
const leave = (state: RoomState, seat: number): RoomState => {
  const decision = decideLeave(state, seat);
  if (!decision.ok) throw new Error(decision.code);
  return apply(state, decision.events);
};
const match = (state: RoomState) => viewFor(state, 0).match;
const points = (state: RoomState) => match(state)?.points;
const scores = (state: RoomState) => state.players.map((p) => p.score);

describe("gamePoints", () => {
  it("gives points by place, listed by seat", () => {
    expect(gamePoints([2, 0, 3, 1])).toEqual([2, 0, 3, 1]);
    expect(gamePoints([1, 2, 0])).toEqual([0, 3, 2]);
    expect(gamePoints([1, 0])).toEqual([0, 3]);
  });
});

describe("matchWinner", () => {
  it("needs 10 points or more, and nobody else with as many", () => {
    expect(matchWinner([9, 7, 0, 2], 10)).toBeNull();
    expect(matchWinner([9, 10, 0], 10)).toBe(1);
    expect(matchWinner([10, 3], 10)).toBe(0);
    expect(matchWinner([12, 10, 11, 3], 10)).toBe(0);
  });

  it("has none while the top is tied", () => {
    for (const tied of [
      [10, 10],
      [11, 4, 11],
      [12, 12, 12, 10],
    ]) {
      expect(matchWinner(tied, 10)).toBeNull();
    }
  });

  it("works with totals below 0", () => {
    expect(matchWinner([-2, 10, -5], 10)).toBe(1);
    expect(matchWinner([-2, -1], 10)).toBeNull();
  });
});

describe("a match", () => {
  it.each([
    [2, [1, 0], [0, 3]],
    [3, [2, 0, 1], [2, 0, 3]],
    [4, [3, 1, 0, 2], [1, 2, 0, 3]],
  ])("with %i players starts at 0 and adds the points of each game", (n, order, won) => {
    const first = deal(matchRoom(n));
    expect(match(first)).toEqual({
      target: 10,
      points: Array(n).fill(0),
      lastGame: null,
      winner: null,
    });
    const two = games(end(first, order), order);
    expect(match(two)).toEqual({
      target: 10,
      points: won.map((p) => 2 * p),
      lastGame: won,
      winner: null,
    });
    expect(match(deal(two))).toMatchObject({ points: won.map((p) => 2 * p), lastGame: null });
  });

  it("never touches the room scoreboard, and the room scoreboard never touches it", () => {
    const before = games(lobby(4), [0, 1, 2, 3]);
    expect(scores(before)).toEqual([3, 1, -1, -3]);
    const during = games(applyEvent(before, matchOn), [1, 0, 2, 3]);
    expect(points(during)).toEqual([2, 3, 1, 0]);
    expect(scores(during)).toEqual([3, 1, -1, -3]);
    const after = games(applyEvent(during, matchOff), [0, 1, 2, 3]);
    expect(match(after)).toBeNull();
    expect(scores(after)).toEqual([6, 2, -2, -6]);
  });

  it.each([
    [2, [0, 1], 4, [12, 0]],
    [3, [0, 1, 2], 4, [12, 8, 0]],
    [4, [0, 1, 2, 3], 4, [12, 8, 4, 0]],
  ])("with %i players ends when one player leads with 10 or more", (n, order, count, total) => {
    let state = matchRoom(n);
    for (let i = 1; i < count; i++) {
      state = games(state, order);
      expect(match(state)?.winner).toBeNull();
    }
    state = games(state, order);
    expect(match(state)).toMatchObject({ points: total, winner: 0 });
  });

  it("goes on after a tie at 10, until one player leads", () => {
    // 3+3+2+2 = 10 for both.
    const tied = games(matchRoom(3), [0, 1, 2], [0, 1, 2], [1, 0, 2], [1, 0, 2]);
    expect(match(tied)).toMatchObject({ points: [10, 10, 0], winner: null });
    const running = deal(tied);
    expect(points(running)).toEqual([10, 10, 0]);
    expect(match(end(running, [2, 0, 1]))).toMatchObject({ points: [12, 10, 3], winner: 0 });
  });

  it("with four players, ends with several players over 10 when one of them leads", () => {
    const tied = games(matchRoom(4), [0, 1, 2, 3], [0, 1, 2, 3], [1, 0, 2, 3], [1, 0, 2, 3]);
    expect(match(tied)).toMatchObject({ points: [10, 10, 4, 0], winner: null });
    const over = games(tied, [2, 3, 0, 1]);
    expect(match(over)).toMatchObject({ points: [11, 10, 7, 2], winner: 0 });
  });

  it("starts again from 0 once it is over, and the last winner of a game leads", () => {
    const over = games(matchRoom(3), [0, 1, 2], [0, 1, 2], [0, 1, 2], [1, 0, 2]);
    expect(match(over)).toMatchObject({ points: [11, 9, 0], winner: 0 });
    const next = again(over);
    expect(match(next)).toEqual({ target: 10, points: [0, 0, 0], lastGame: null, winner: null });
    expect(next.game?.whoseTurn).toBe(1);
  });
});

describe("leaving during a match", () => {
  it("keeps the others' points, with the points for fewer players from then on", () => {
    const state = leave(games(matchRoom(4), [1, 0, 2, 3], [1, 2, 0, 3]), 1);
    expect(points(state)).toEqual([3, 6, 3, 0]);
    const next = again(state);
    expect(points(next)).toEqual([3, 3, 0]);
    expect(next.game?.whoseTurn).toBe(1);
    expect(match(end(next, [2, 0, 1]))).toMatchObject({ points: [5, 3, 3], lastGame: [2, 0, 3] });
  });

  it("starts from 0 for everyone when the winner of the match left", () => {
    const over = games(matchRoom(3), ...Array(4).fill([0, 1, 2]));
    expect(match(over)).toMatchObject({ points: [12, 8, 0], winner: 0 });
    const without = leave(over, 0);
    expect(match(without)).toEqual(match(over));
    expect(points(again(without))).toEqual([0, 0]);
  });

  /** 0 and 1 have 10 points each and play another game. */
  const tiedAt10 = () =>
    deal(games(matchRoom(4), [0, 1, 2, 3], [0, 1, 2, 3], [1, 0, 2, 3], [1, 0, 2, 3]));

  it("a player who left can never win the match, not even after their last card", () => {
    const running = deal(games(matchRoom(3), ...Array(3).fill([0, 1, 2])));
    expect(points(running)).toEqual([9, 6, 0]);
    // Out of cards first, then gone: 12 points, but the others are below 10.
    const out = { ...running, game: { ...running.game!, finished: [0] } };
    const over = end(leave(out, 0), [0, 2, 1]);
    expect(match(over)).toMatchObject({ points: [12, 6, 2], winner: null, gone: [0] });
    const next = again(over);
    expect(match(next)).toEqual({ target: 10, points: [6, 2], lastGame: null, winner: null });
    expect(next.game?.whoseTurn).toBe(1);
  });

  it("a player who left cannot keep the match tied", () => {
    const state = leave(tiedAt10(), 1);
    const over = end(state, [2, 3, 0, 1]);
    expect(match(over)).toMatchObject({ points: [11, 10, 7, 2], winner: 0, gone: [1] });
    // Level at 10 at the end: the one who is still here wins.
    const level = { ...tiedAt10(), match: { ...tiedAt10().match!, points: [9, 10, 0, 0] } };
    expect(match(end(leave(level, 1), [2, 3, 0, 1]))).toMatchObject({
      points: [10, 10, 3, 2],
      winner: 0,
    });
    // Ahead at the end, after leaving without cards.
    const out = { ...tiedAt10(), game: { ...tiedAt10().game!, finished: [1] } };
    expect(match(end(leave(out, 1), [1, 0, 2, 3]))).toMatchObject({
      points: [12, 13, 5, 0],
      winner: 0,
    });
  });

  it("two players who stay can still be tied, and then the match goes on", () => {
    const state = leave(tiedAt10(), 3);
    expect(match(end(state, [2, 0, 1, 3]))).toMatchObject({ points: [12, 11, 7, 0], winner: 0 });
    const level = {
      ...tiedAt10(),
      match: { ...tiedAt10().match!, points: [10, 11, 0, 0] },
    };
    expect(match(end(leave(level, 3), [2, 0, 1, 3]))).toMatchObject({ winner: null });
  });

  it("goes to another game when one of two tied players leaves afterwards", () => {
    const tied = games(matchRoom(3), [0, 1, 2], [0, 1, 2], [1, 0, 2], [1, 0, 2]);
    const without = leave(tied, 0);
    expect(match(without)).toEqual(match(tied));
    const next = again(without);
    expect(match(next)).toMatchObject({ points: [10, 0], winner: null });
    expect(match(end(next, [1, 0]))).toMatchObject({ points: [10, 3], winner: 0 });
  });

  it("a person who joins after the first game starts the next one with 0 points", () => {
    const state = leave(games(matchRoom(3), [0, 1, 2]), 2);
    const joined = decideJoin(state, "New", "h");
    if (!joined.ok) throw new Error(joined.code);
    expect(points(again(apply(state, joined.events)))).toEqual([3, 2, 0]);
  });

  it("in the lobby keeps the choice, and the first game has a 0 for every seat", () => {
    const state = leave(matchRoom(4), 0);
    expect(points(deal(state))).toEqual([0, 0, 0]);
  });
});

describe("decideSetMatch", () => {
  it("is for the host only and never during a game", () => {
    const state = lobby(2);
    expect(decideSetMatch(state, 0, 10)).toEqual({ ok: true, events: [matchOn] });
    expect(decideSetMatch(state, 1, 10)).toEqual({ ok: false, code: "NOT_HOST" });
    for (const room of [lobby(2), matchRoom(2)]) {
      for (const target of [10, null] as const) {
        expect(decideSetMatch(deal(room), 0, target)).toEqual({
          ok: false,
          code: "GAME_ALREADY_STARTED",
        });
      }
    }
    expect(() => applyEvent(deal(state), matchOn)).toThrow();
  });

  it("changes nothing when the choice is the same, so no points are lost", () => {
    expect(decideSetMatch(games(matchRoom(2), [0, 1]), 0, 10)).toEqual({ ok: true, events: [] });
    expect(decideSetMatch(lobby(2), 0, null)).toEqual({ ok: true, events: [] });
  });

  it("switching off loses the points: switched on again, the match starts from 0", () => {
    const state = games(matchRoom(2), [0, 1], [0, 1]);
    const off = apply(state, [matchOff]);
    expect(match(off)).toBeNull();
    const on = applyEvent(off, matchOn);
    expect(match(on)).toEqual({ target: 10, points: null, lastGame: null, winner: null });
    expect(points(deal(on))).toEqual([0, 0]);
  });
});

describe("a room without a limit", () => {
  it("has no match and scores as before; a log without MatchSet is such a room", () => {
    const state = games(lobby(4), ...Array(5).fill([0, 1, 2, 3]));
    expect(match(state)).toBeNull();
    expect(state).not.toHaveProperty("match");
    expect(scores(state)).toEqual([15, 5, -5, -15]);
  });
});
