import { describe, expect, it } from "vitest";
import { applyAction, fullDeck, startLaterGame, type GameState } from "@tien-len/rules";
import { seededRandomInt } from "../../testing/prng";
import type { Difficulty } from "../events";
import { shuffle } from "../shuffle";
import { chooseBotMove } from "./index";
import { playBotGame } from "./simulate";
import { hand, randomPositions } from "./testkit";
import { botViewOf } from "./view";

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

  it("never answer three 2s with an illegal move, and medium and hard do chop them", () => {
    const twos = hand("2S", "2C", "2D");
    const chops = { easy: 0, medium: 0, hard: 0 };
    for (let n = 0; n < 300; n++) {
      const rand = seededRandomInt(7000 + n);
      // Seat 0 leads the 2s and has 3 cards left. Seat 3 answers with 13 cards from 3 to 9, so
      // long double straights are common.
      const rest = shuffle(fullDeck(), rand).filter((c) => c.rank !== 15);
      const mine = rest.filter((c) => c.rank <= 9).slice(0, 13);
      const others = rest.filter((c) => !mine.includes(c));
      const deal = [
        [...twos, ...others.slice(0, 3)],
        others.slice(3, 13),
        others.slice(13, 23),
        mine,
      ];
      const led = applyAction(startLaterGame(deal, [0, 1, 2, 3]), {
        type: "play",
        seat: 0,
        cards: twos,
      });
      if (!led.ok) throw new Error(led.reason);
      const state: GameState = led.state;
      for (const level of LEVELS) {
        const move = chooseBotMove(level, botViewOf(state, 3, twos, false), {
          rand: seededRandomInt(n),
          maxSamples: 3,
          budgetMs: Infinity,
          now: () => 0,
        });
        expect(applyAction(state, { ...move, seat: 3 }).ok).toBe(true);
        if (move.type === "play") chops[level]++;
      }
    }
    expect(chops.easy).toBe(0);
    expect(chops.medium).toBeGreaterThan(0);
    expect(chops.hard).toBeGreaterThan(0);
  });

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
