import { describe, expect, it } from "vitest";
import { seededRandomInt } from "../testing/prng";
import { ROOM_CODE_ALPHABET, generateRoomCode } from "./roomCode";

describe("generateRoomCode", () => {
  it("has 5 chars, all from the alphabet (no 0/O/1/I/L)", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode(() => false);
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
    }
    expect(ROOM_CODE_ALPHABET).toBe("ABCDEFGHJKMNPQRSTUVWXYZ23456789");
  });

  it("regenerates while the code collides with an active room", () => {
    const first = generateRoomCode(() => false, seededRandomInt(3));
    // Same seed would yield `first` again; the collision check must force a different code.
    const second = generateRoomCode((c) => c === first, seededRandomInt(3));
    expect(second).not.toBe(first);
  });

  it("gives up with an error instead of looping forever", () => {
    expect(() => generateRoomCode(() => true)).toThrow();
  });
});
