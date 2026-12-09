import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPool, resetTables } from "../testing/db";
import type { GameEvent } from "../game/events";
import { createEventStore } from "./eventStore";

const pool = createTestPool();
const store = createEventStore(pool);

const created: GameEvent = { type: "GameCreated", payload: {} };
const joined = (seat: number): GameEvent => ({
  type: "PlayerJoined",
  payload: { seat, name: `P${seat}`, tokenHash: "h" },
});
const passed = (seat: number): GameEvent => ({ type: "Passed", payload: { seat } });

const status = async (id: string) =>
  (await pool.query<{ status: string }>("SELECT status FROM games WHERE id = $1", [id])).rows[0]
    ?.status;
const count = async (id: string) =>
  (
    await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM game_events WHERE game_id = $1",
      [id],
    )
  ).rows[0]?.n;

beforeEach(() => resetTables(pool));
afterAll(() => pool.end());

describe("eventStore", () => {
  it("createGame stores the game as lobby with seq 0.. events", async () => {
    const id = await store.createGame("ABCDE", [created, joined(0)]);
    expect(await status(id)).toBe("lobby");
    const { rows } = await pool.query(
      "SELECT seq, type FROM game_events WHERE game_id = $1 ORDER BY seq",
      [id],
    );
    expect(rows).toEqual([
      { seq: 0, type: "GameCreated" },
      { seq: 1, type: "PlayerJoined" },
    ]);
  });

  it("appends in order and load returns events ordered by seq with payloads intact", async () => {
    const id = await store.createGame("ABCDE", [created]);
    expect(await store.append(id, 1, joined(0))).toEqual({ ok: true, nextSeq: 2 });
    expect(await store.append(id, 2, [joined(1), joined(2)])).toEqual({ ok: true, nextSeq: 4 });
    expect(await store.load(id)).toEqual([created, joined(0), joined(1), joined(2)]);
  });

  it("returns a conflict for a duplicate seq and writes nothing", async () => {
    const id = await store.createGame("ABCDE", [created]);
    await store.append(id, 1, joined(0));
    expect(await store.append(id, 1, joined(1))).toEqual({ ok: false, conflict: true });
    expect(await store.load(id)).toEqual([created, joined(0)]);
  });

  it("returns a conflict for a gap in seq", async () => {
    const id = await store.createGame("ABCDE", [created]);
    expect(await store.append(id, 5, joined(0))).toEqual({ ok: false, conflict: true });
    expect(await count(id)).toBe(1);
  });

  it("is all-or-nothing for a batch", async () => {
    const id = await store.createGame("ABCDE", [created]);
    expect(await store.append(id, 0, [joined(0), joined(1)])).toEqual({
      ok: false,
      conflict: true,
    });
    expect(await count(id)).toBe(1);
    expect(await status(id)).toBe("lobby");
  });

  it("lets exactly one of two concurrent appends for the same seq win", async () => {
    const id = await store.createGame("ABCDE", [created]);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => store.append(id, 1, passed(i))),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toHaveLength(7);
    expect(await count(id)).toBe(2);
  });

  it("updates games.status together with the event", async () => {
    const id = await store.createGame("ABCDE", [created]);
    await store.append(id, 1, {
      type: "GameStarted",
      payload: { hands: [], leader: 0, requiredCard: { rank: 3, suit: 0 } },
    });
    expect(await status(id)).toBe("playing");
    await store.append(id, 2, { type: "GameFinished", payload: { finishOrder: [0, 1, 2, 3] } });
    expect(await status(id)).toBe("finished");
  });

  it("keeps status unchanged when the append conflicts", async () => {
    const id = await store.createGame("ABCDE", [created]);
    await store.append(id, 9, { type: "GameFinished", payload: { finishOrder: [] } });
    expect(await status(id)).toBe("lobby");
  });

  it("deletes events when the game is deleted", async () => {
    const id = await store.createGame("ABCDE", [created, joined(0)]);
    await pool.query("DELETE FROM games WHERE id = $1", [id]);
    expect(await count(id)).toBe(0);
  });

  it("rejects an unknown status through the CHECK constraint", async () => {
    await expect(
      pool.query("INSERT INTO games (room_code, status) VALUES ('X', 'bogus')"),
    ).rejects.toThrow();
  });
});
