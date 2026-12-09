import { describe, expect, it } from "vitest";
import { fullDeck, cardValue } from "@tien-len/rules";
import { seededRandomInt } from "../testing/prng";
import { shuffle } from "./shuffle";

describe("shuffle", () => {
  it("keeps every element exactly once and does not mutate the input", () => {
    const deck = fullDeck();
    const copy = [...deck];
    const out = shuffle(deck, seededRandomInt(1));
    expect(deck).toEqual(copy);
    expect(out.map(cardValue).sort((a, b) => a - b)).toEqual(copy.map(cardValue));
  });

  it("is deterministic for the same seed and differs across seeds", () => {
    const a = shuffle(fullDeck(), seededRandomInt(7));
    const b = shuffle(fullDeck(), seededRandomInt(7));
    const c = shuffle(fullDeck(), seededRandomInt(8));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("calls randomInt with a shrinking bound (Fisher-Yates)", () => {
    const bounds: number[] = [];
    shuffle([1, 2, 3, 4], (n) => {
      bounds.push(n);
      return 0;
    });
    expect(bounds).toEqual([4, 3, 2]);
  });

  it("reaches every permutation of 3 items with a uniform-ish spread", () => {
    const rand = seededRandomInt(42);
    const counts = new Map<string, number>();
    for (let i = 0; i < 6000; i++) {
      const key = shuffle([1, 2, 3], rand).join("");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    for (const n of counts.values()) expect(n).toBeGreaterThan(800);
  });

  it("handles empty and single-element input", () => {
    expect(shuffle([], seededRandomInt(1))).toEqual([]);
    expect(shuffle([9], seededRandomInt(1))).toEqual([9]);
  });
});
