import { webcrypto } from "node:crypto";
import { applyAction, cardValue, isGameOver } from "@tien-len/rules";
import { localView } from "./localView";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seededRandomInt } from "../../../server/src/game/prng";
import {
  act,
  botAct,
  botWaitMs,
  browserRandomInt,
  startPractice,
  suggest,
  type Practice,
} from "./practice";

/** Seat 0 follows every hint (or passes), the bots play themselves. */
function playOut(start: Practice): Practice {
  let practice = start;
  for (let steps = 0; !isGameOver(practice.game); steps++) {
    if (steps > 1000) throw new Error("did not finish");
    if (practice.game.whoseTurn !== 0) {
      practice = botAct(practice);
      continue;
    }
    const hint = suggest(practice);
    const action = hint ? ({ type: "play", cards: hint } as const) : ({ type: "pass" } as const);
    expect(applyAction(practice.game, { ...action, seat: 0 }).ok).toBe(true);
    const after = act(practice, action);
    if (!after) throw new Error("rejected");
    practice = after;
  }
  return practice;
}

describe("practice game", () => {
  it("deals 13 different cards to each of 4 seats; the 3♠ leads", () => {
    const { game } = startPractice(seededRandomInt(1));
    expect(game.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(game.hands.flat().map(cardValue)).size).toBe(52);
    expect(game.requiredCard).toEqual({ rank: 3, suit: 0 });
  });

  it("bots leave time for the deal, before the first move only", () => {
    const start = startPractice(seededRandomInt(1));
    expect(botWaitMs(start)).toBeGreaterThanOrEqual(2000);
    expect(botWaitMs(start)).toBeLessThanOrEqual(2300);
    expect(botWaitMs(botAct(start))).toBeLessThanOrEqual(900);
  });

  it("each game has its own id, which its moves keep, also without crypto.randomUUID", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (a: Uint32Array<ArrayBuffer>) => webcrypto.getRandomValues(a),
    });
    const [one, two] = [startPractice(), startPractice()];
    const id = (practice: Practice) => localView(practice, "Me").gameId;
    expect(id(one)).not.toBe(id(two));
    expect(id(playOut(one))).toBe(id(one));
    vi.unstubAllGlobals();
  });

  it("100 seeded games reach the end, and every hint on the way is legal", () => {
    for (let seed = 0; seed < 100; seed++) {
      const { finished } = playOut(startPractice(seededRandomInt(seed))).game;
      expect([...finished].sort()).toEqual([0, 1, 2, 3]);
    }
  });

  it("the previous winner leads the next game with no required card", () => {
    const { game } = startPractice(seededRandomInt(2), [2, 0, 1, 3]);
    expect(game).toMatchObject({ whoseTurn: 2, requiredCard: null });
  });

  it("rejects an illegal action", () => {
    let practice = startPractice(seededRandomInt(3));
    while (practice.game.whoseTurn !== 0) practice = botAct(practice);
    expect(act(practice, { type: "play", cards: [] })).toBeNull();
  });
});

describe("browserRandomInt", () => {
  afterEach(() => vi.restoreAllMocks());

  it("uses crypto.getRandomValues, never Math.random, and stays in range", () => {
    const math = vi.spyOn(Math, "random");
    const secure = vi.spyOn(crypto, "getRandomValues");
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(browserRandomInt(5));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(secure).toHaveBeenCalled();
    expect(math).not.toHaveBeenCalled();
  });

  it("draws again instead of favouring low numbers", () => {
    const draws = [2 ** 32 - 1, 7];
    vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
      (array as unknown as Uint32Array)[0] = draws.shift() as number;
      return array;
    });
    expect(browserRandomInt(5)).toBe(2);
    expect(draws).toEqual([]);
  });
});
