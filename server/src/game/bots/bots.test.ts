import { describe, expect, it } from "vitest";
import { applyAction, fullDeck, isGameOver, startFirstGame, type GameState } from "@tien-len/rules";
import { seededRandomInt } from "../../testing/prng";
import { shuffle } from "../shuffle";
import type { Difficulty } from "../events";
import { chooseBotMove } from "./index";
import { playBotGame } from "./simulate";
import { botViewOf } from "./view";

const LEVELS: Difficulty[] = ["easy", "medium", "hard"];

describe("bots of every level", () => {
  it("1,000 random games mixing all three levels never produce an illegal move", () => {
    for (let game = 0; game < 1000; game++) {
      const rand = seededRandomInt(5000 + game);
      const levels = [0, 1, 2, 3].map(() => LEVELS[rand(3)] as Difficulty);
      // playBotGame throws on any move the rules reject.
      expect(playBotGame(levels, game + 1)).toHaveLength(4);
    }
  }, 120_000);

  it("hard wins clearly more than its 25% share against three easy bots (200 seeded games)", () => {
    let wins = 0;
    for (let game = 0; game < 200; game++) {
      if (playBotGame(["hard", "easy", "easy", "easy"], 10_000 + game)[0] === 0) wins++;
    }
    expect(wins / 200).toBeGreaterThan(0.35);
  }, 60_000);
});

/** Random mid-game positions where seat `seat` must move: deals, then plays easy moves a while. */
function positions(count: number): { state: GameState; played: never[] }[] {
  const out: { state: GameState; played: never[] }[] = [];
  for (let i = 0; out.length < count; i++) {
    const rand = seededRandomInt(900 + i);
    const deck = shuffle(fullDeck(), rand);
    let state = startFirstGame([0, 1, 2, 3].map((p) => deck.slice(p * 13, p * 13 + 13)));
    const played: never[] = [];
    const steps = rand(40);
    for (let s = 0; s < steps && !isGameOver(state); s++) {
      const seat = state.whoseTurn;
      const move = chooseBotMove("easy", botViewOf(state, seat, played, false));
      const r = applyAction(state, { ...move, seat } as never);
      if (!r.ok) throw new Error(r.reason);
      if (move.type === "play") played.push(...(move.cards as never[]));
      state = r.state;
    }
    if (!isGameOver(state)) out.push({ state, played: [...played] });
  }
  return out;
}

describe("decision time", () => {
  for (const level of ["medium", "hard"] as const) {
    it(`${level} decides in under 50 ms in each of 100 random positions`, () => {
      for (const { state, played } of positions(100)) {
        const view = botViewOf(state, state.whoseTurn, played, false);
        const start = performance.now();
        chooseBotMove(level, view);
        expect(performance.now() - start).toBeLessThan(50);
      }
    });
  }
});
