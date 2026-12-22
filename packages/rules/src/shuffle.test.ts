import { describe, expect, it } from "vitest";
import { shuffle } from "./shuffle";

describe("shuffle", () => {
  it("takes its randomness from the caller and leaves the input alone", () => {
    const input = [1, 2, 3, 4];
    const bounds: number[] = [];
    const out = shuffle(input, (n) => {
      bounds.push(n);
      return 0;
    });
    expect(bounds).toEqual([4, 3, 2]);
    expect([...out].sort()).toEqual([1, 2, 3, 4]);
    expect(input).toEqual([1, 2, 3, 4]);
  });
});
