import { describe, expect, it } from "vitest";
import { seededRandomInt } from "../../testing/prng";
import type { Difficulty } from "../events";
import { chooseBotMove } from "./index";
import { playBotGame } from "./simulate";
import { randomPositions } from "./testkit";

const LEVELS: Difficulty[] = ["easy", "medium", "hard"];

describe("bots of every level", () => {
  it("1,000 random games mixing all three levels never produce an illegal move", () => {
    for (let game = 0; game < 1000; game++) {
      const rand = seededRandomInt(5000 + game);
      const levels = [0, 1, 2, 3].map(() => LEVELS[rand(3)] as Difficulty);
      // playBotGame throws on any move the rules reject.
      // Few samples: this checks the rules, not strength.
      expect(playBotGame(levels, game + 1, 3)).toHaveLength(4);
    }
  }, 120_000);

  it("hard wins clearly more than its 25% share against three easy bots (200 seeded games)", () => {
    let wins = 0;
    for (let game = 0; game < 200; game++) {
      if (playBotGame(["hard", "easy", "easy", "easy"], 10_000 + game, 3)[0] === 0) wins++;
    }
    expect(wins / 200).toBeGreaterThan(0.35);
  }, 60_000);

  it("hard takes 1st place in at least 32% of 200 seeded games against three medium bots", () => {
    let wins = 0;
    for (let game = 0; game < 200; game++) {
      const seat = game % 4;
      const levels = [0, 1, 2, 3].map((s): Difficulty => (s === seat ? "hard" : "medium"));
      if (playBotGame(levels, 20_000 + game)[0] === seat) wins++;
    }
    expect(wins / 200).toBeGreaterThanOrEqual(0.32);
  }, 300_000);
});

// Only a smoke check: hard.test.ts checks the time budget itself, with a fake clock.
it("hard decides in well under 200 ms of real time in 100 random positions", () => {
  for (const { view } of randomPositions(100)) {
    const start = performance.now();
    chooseBotMove("hard", view);
    expect(performance.now() - start).toBeLessThan(200);
  }
});
