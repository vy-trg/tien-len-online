import { describe, expect, it } from "vitest";
import { RoomRegistry, createRoom, IDLE_MS } from "./rooms";

const mk = (code: string, now: number) =>
  createRoom({
    gameId: "g",
    code,
    state: {
      phase: "lobby",
      host: 0,
      players: [],
      game: null,
      gameNumber: 0,
      stats: [],
      tableIsChop: false,
      played: [],
      round: [],
      waiting: [],
      waiterCount: 0,
      picks: {},
      former: [],
    },
    nextSeq: 0,
    now,
  });

describe("RoomRegistry", () => {
  it("removes rooms idle for 30 minutes and keeps active ones", () => {
    const reg = new RoomRegistry();
    reg.add(mk("OLD22", 0));
    const fresh = mk("NEW22", 0);
    reg.add(fresh);
    fresh.lastActivity = 10 * 60 * 1000;
    expect(reg.sweep(IDLE_MS - 1)).toEqual([]);
    expect(reg.sweep(IDLE_MS)).toEqual(["OLD22"]);
    expect(reg.get("OLD22")).toBeUndefined();
    expect(reg.get("NEW22")).toBe(fresh);
  });

  it("treats reserved codes as taken until the room is added or released", () => {
    const reg = new RoomRegistry();
    reg.reserve("AAAAA");
    expect(reg.has("AAAAA")).toBe(true);
    reg.release("AAAAA");
    expect(reg.has("AAAAA")).toBe(false);
    reg.reserve("BBBBB");
    reg.add(mk("BBBBB", 0));
    expect(reg.has("BBBBB")).toBe(true);
  });
});

describe("Room.run", () => {
  it("runs jobs one at a time in order, even if one fails", async () => {
    const room = mk("AAAAA", 0);
    const log: string[] = [];
    const slow = room.run(async () => {
      await new Promise((r) => setTimeout(r, 20));
      log.push("slow");
    });
    const boom = room.run(async () => {
      log.push("boom");
      throw new Error("x");
    });
    const last = room.run(async () => void log.push("last"));
    await expect(boom).rejects.toThrow("x");
    await Promise.all([slow, last]);
    expect(log).toEqual(["slow", "boom", "last"]);
  });
});
