import { describe, expect, it } from "vitest";
import { applyAction, isGameOver, leaveGame, type GameState } from "@tien-len/rules";
import { seededRandomInt } from "../../testing/prng";
import type { Difficulty } from "../events";
import { chooseEasyMove } from "./easy";
import { chooseMediumMove } from "./medium";
import { finishingPlace, playerOf } from "./rollout";
import { randomPositions } from "./testkit";
import { botViewOf } from "./view";

const LEVELS = ["easy", "medium", "hard", null] as const;

/** The slow, obviously right version: real rules, real bots (hard and humans as medium). */
function placeByRealGame(start: GameState, levels: (Difficulty | null)[], seat: number): number {
  let state = start;
  while (!isGameOver(state)) {
    const choose = levels[state.whoseTurn] === "easy" ? chooseEasyMove : chooseMediumMove;
    const move = choose(botViewOf(state, state.whoseTurn, [], false));
    const r = applyAction(state, { ...move, seat: state.whoseTurn });
    if (!r.ok) throw new Error(r.reason);
    state = r.state;
  }
  return state.finished.indexOf(seat);
}

describe("finishingPlace", () => {
  it("matches a real game between bots of the given levels, for every seat of 2 to 4 players", () => {
    for (const seats of [2, 3, 4]) {
      for (const [i, position] of randomPositions(100, seats).entries()) {
        const active = position.state.hands.findIndex((h) => h.length > 0);
        const state = i % 2 ? position.state : leaveGame(position.state, active);
        if (isGameOver(state)) continue;
        // The first play of the first game is never inside a rollout.
        if (state.requiredCard) continue;
        const rand = seededRandomInt(i);
        const levels = state.hands.map(() => LEVELS[rand(4)] as Difficulty | null);
        const players = state.hands.map((h, s) => playerOf(state.left?.includes(s) ? [] : h));
        for (let seat = 0; seat < seats; seat++) {
          if (state.left?.includes(seat)) continue;
          expect(finishingPlace({ ...state, levels }, players, seat)).toBe(
            placeByRealGame(state, levels, seat),
          );
        }
      }
    }
  });
});
