import { describe, expect, it } from "vitest";
import { applyAction, isGameOver, type GameState } from "@tien-len/rules";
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
      for (const [i, { state }] of randomPositions(100, seats).entries()) {
        // The first play of the first game is never inside a rollout.
        if (state.requiredCard) continue;
        const rand = seededRandomInt(i);
        const levels = state.hands.map(() => LEVELS[rand(4)] as Difficulty | null);
        const players = state.hands.map(playerOf);
        for (let seat = 0; seat < seats; seat++) {
          expect(finishingPlace({ ...state, levels }, players, seat)).toBe(
            placeByRealGame(state, levels, seat),
          );
        }
      }
    }
  });
});
