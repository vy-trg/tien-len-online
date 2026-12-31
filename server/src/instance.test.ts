import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replay } from "./game/events";
import { resetTables, TEST_DATABASE_URL } from "./testing/db";
import {
  createHarness,
  emit,
  killLockConnection,
  last,
  lasting,
  playUntil,
  waitFor,
  type Client,
} from "./testing/harness";
import { seededRandomInt } from "./testing/prng";
import { createDatabaseProxy } from "./testing/proxy";

type Harness = ReturnType<typeof createHarness>;

let running: Harness[] = [];
let proxy: Awaited<ReturnType<typeof createDatabaseProxy>> | undefined;
const instance = (options: Parameters<typeof createHarness>[0] = {}) => {
  const h = createHarness({ rand: seededRandomInt(77), botDelayMs: () => 5, ...options });
  running.push(h);
  return h;
};
const health = (h: Harness) =>
  fetch(`${h.url}/api/health`).then(async (r) => [r.status, await r.json()]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Two humans and a bot, stopped mid-game on a human's turn so that nothing moves by itself. */
async function midGame(h: Harness): Promise<[Client, Client]> {
  const [a, b] = (await h.lobbyOf(2)) as [Client, Client];
  await emit(a.socket, "room:addBot", { difficulty: "easy" });
  await emit(a.socket, "game:start");
  await playUntil([a, b], () => {
    const [va, vb] = [last(a), last(b)];
    const settled = va.phase === "playing" && va.whoseTurn === vb.whoseTurn;
    return settled && va.table !== null && (va.whoseTurn ?? 9) < 2;
  });
  return [a, b];
}

beforeEach(async () => {
  const h = createHarness();
  await resetTables(h.pool);
  await h.pool.end();
});
afterEach(async () => {
  vi.restoreAllMocks();
  try {
    for (const h of running) await h.stop();
  } finally {
    running = [];
    await proxy?.cut();
    proxy = undefined;
  }
});

describe("two instances on one database", () => {
  it("the second waits until the first closes, then a mid-game room continues on it", async () => {
    const one = instance();
    await one.start();
    const [a, b] = await midGame(one);
    const before = [lasting(a), lasting(b)];

    const two = instance();
    await two.start({}, { wait: false });
    await sleep(200);
    expect(await health(one)).toEqual([200, { ok: true, db: true, active: true }]);
    expect(await health(two)).toEqual([200, { ok: true, db: true, active: false }]);
    expect(two.app.rooms.size).toBe(0);
    for (const [event, payload] of [
      ["room:rejoin", { code: a.code, seatToken: a.seatToken }],
      ["room:create", { name: "Early" }],
      ["room:join", { code: a.code, name: "Early" }],
    ] as const) {
      const res = await emit(two.open().socket, event, payload);
      expect(res).toEqual({ ok: false, code: "SERVER_STARTING" });
    }

    await one.app.close();
    await waitFor(() => two.app.active, "the second instance to take over");
    expect(await health(two)).toEqual([200, { ok: true, db: true, active: true }]);

    const a2 = await two.rejoin(a.code, a.seatToken);
    const b2 = await two.rejoin(b.code, b.seatToken);
    await waitFor(() => [a2, b2].every((c) => last(c)?.disconnected.length === 0), "both back");
    expect([lasting(a2), lasting(b2)]).toEqual(before);
    await playUntil([a2, b2], () => [a2, b2].every((c) => last(c).phase === "finished"));
    const room = two.app.rooms.get(a.code)!;
    expect(replay(await two.store.load(room.gameId))).toEqual(room.state);
  }, 45_000);

  it("on close, finishes the room creation it had already accepted before handing over", async () => {
    const one = instance();
    await one.start();
    const c = one.open();
    await waitFor(() => c.socket.connected, "connect");
    const connect = one.pool.connect.bind(one.pool);
    vi.spyOn(one.pool, "connect").mockImplementation((async () => {
      await sleep(200);
      return connect();
    }) as never);
    const created = emit<{ code: string; seatToken: string }>(c.socket, "room:create", {
      name: "An",
    });
    await waitFor(() => vi.mocked(one.pool.connect).mock.calls.length > 0, "create to start");
    await one.app.close();
    const res = await created;
    expect(res.ok).toBe(true);

    const two = instance();
    await two.start();
    expect((await two.rejoin(res.code, res.seatToken)).res).toMatchObject({ ok: true, seat: 0 });
  });

  it("an instance closed while it waits never becomes active", async () => {
    const one = instance();
    await one.start();
    const two = instance();
    await two.start({}, { wait: false });
    await two.app.close();
    await one.app.close();
    await sleep(100);
    expect(two.app.active).toBe(false);
  });

  it("keeps waiting when the database is down at startup", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = instance();
    await h.start({ lockUrl: "postgres://x:x@127.0.0.1:1/x" }, { wait: false });
    await sleep(100);
    expect(await health(h)).toMatchObject([200, { ok: true, active: false }]);
  });
});

describe("losing the lock connection", () => {
  it("rebuilds the rooms from the log, and clients can come back by themselves", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = instance();
    await h.start();
    const [a, b] = await midGame(h);
    const before = [lasting(a), lasting(b)];
    const oldRoom = h.app.rooms.get(a.code)!;
    const reasons: string[] = [];
    a.socket.on("disconnect", (reason) => reasons.push(reason));

    await killLockConnection(h.pool);
    await waitFor(() => reasons.length > 0, "the old connection to close");
    // "io server disconnect" would tell the client its seat was taken and stop it reconnecting.
    expect(reasons).toEqual(["transport close"]);
    await waitFor(
      () => h.app.active && h.app.rooms.get(a.code) !== undefined,
      "the lock to be taken again",
    );

    const room = h.app.rooms.get(a.code)!;
    expect(room).not.toBe(oldRoom);
    expect(room.state).toEqual(oldRoom.state);
    const a2 = await h.rejoin(a.code, a.seatToken);
    const b2 = await h.rejoin(b.code, b.seatToken);
    await waitFor(() => [a2, b2].every((c) => last(c)?.disconnected.length === 0), "both back");
    expect([lasting(a2), lasting(b2)]).toEqual(before);
    await playUntil([a2, b2], () => last(a2).phase === "finished");
  }, 45_000);

  it("stops handling events while another instance holds the lock", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // Without the proxy, instance one could reconnect and take the lock back before two tries.
    proxy = await createDatabaseProxy(TEST_DATABASE_URL);
    const one = instance({ lockUrl: proxy.url });
    await one.start();
    const [a] = await midGame(one);
    const two = instance();
    await two.start({}, { wait: false });

    await proxy.cut();
    await waitFor(() => two.app.active, "the second instance to take over");
    expect(one.app.active).toBe(false);
    expect(one.app.rooms.size).toBe(0);
    expect((await one.rejoin(a.code, a.seatToken)).res).toEqual({
      ok: false,
      code: "SERVER_STARTING",
    });
    expect((await two.rejoin(a.code, a.seatToken)).res).toMatchObject({ ok: true });
    expect(one.app.active).toBe(false);
    expect(one.app.rooms.size).toBe(0);
  }, 45_000);

  it("notices by itself when the session no longer holds the lock", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = instance({ lockCheckMs: 20 });
    await h.start();
    // What a transaction-pooling proxy looks like: the connection works, the lock is not ours.
    const { default: pg } = await import("pg");
    const query = pg.Client.prototype.query;
    let lie = true;
    vi.spyOn(pg.Client.prototype, "query").mockImplementation(function (
      this: unknown,
      ...args: unknown[]
    ) {
      if (lie && String(args[0]).includes("pg_locks")) return Promise.resolve({ rowCount: 0 });
      return (query as (...a: unknown[]) => unknown).apply(this, args);
    } as never);
    await waitFor(() => !h.app.active, "the app to stop");
    lie = false;
    await waitFor(() => h.app.active, "the app to start again");
  });
});

describe("an append conflict", () => {
  const conflicted = (
    h: Harness,
    gameId: string,
    seq: number,
    event: Parameters<Harness["store"]["append"]>[2],
  ) => h.store.append(gameId, seq, event).then((r) => expect(r.ok).toBe(true));

  it("reloads the room, sends the fresh state to everyone, and the game goes on", async () => {
    const h = instance();
    await h.start();
    const [a, b] = (await h.lobbyOf(2)) as [Client, Client];
    const room = h.app.rooms.get(a.code)!;
    await conflicted(h, room.gameId, room.nextSeq, {
      type: "PlayerJoined",
      payload: { seat: 2, name: "Bot 1", bot: true, difficulty: "easy" },
    });

    expect(await emit(a.socket, "game:start")).toEqual({ ok: false, code: "CONFLICT" });
    await waitFor(() => [a, b].every((c) => last(c).players.length === 3), "the fresh state");
    expect((await emit(a.socket, "game:start")).ok).toBe(true);
    await playUntil([a, b], () => last(a).phase === "finished");
    expect(replay(await h.store.load(room.gameId))).toEqual(room.state);
  }, 45_000);

  it("moves sockets to their new seats, and lets go of a player who is no longer in the log", async () => {
    const h = instance();
    await h.start();
    const [a, b, c] = (await h.lobbyOf(3)) as [Client, Client, Client];
    const room = h.app.rooms.get(a.code)!;
    await conflicted(h, room.gameId, room.nextSeq, { type: "PlayerLeft", payload: { seat: 1 } });

    const gone = new Promise((r) => b.socket.on("disconnect", r));
    expect(await emit(a.socket, "room:addBot", { difficulty: "easy" })).toMatchObject({
      code: "CONFLICT",
    });
    await waitFor(() => last(c).seat === 1 && last(c).players.length === 2, "the new seat");
    expect(last(c).disconnected).toEqual([]);
    expect(await gone).toBe("transport close");
    expect((await h.rejoin(b.code, b.seatToken)).res).toMatchObject({ code: "INVALID_TOKEN" });
  });

  it("on a bot's turn, the bot still moves after the reload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = instance({ botDelayMs: () => 300 });
    await h.start();
    const [a, b] = await midGame(h);
    await playUntil([a, b], () => last(a).phase === "playing" && last(a).whoseTurn === 2);
    const room = h.app.rooms.get(a.code)!;
    // The bot's move reached the database, but memory never heard about it.
    room.nextSeq -= 1;
    const log = await h.store.load(room.gameId);
    await waitFor(() => room.nextSeq > log.length, "the bot's move");
    expect(replay(await h.store.load(room.gameId))).toEqual(room.state);
  }, 45_000);
});

describe("a database error on a bot's turn", () => {
  it("is tried again, so the room does not stop", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = instance({ botDelayMs: () => 300 });
    await h.start();
    const [a, b] = await midGame(h);
    await playUntil([a, b], () => last(a).phase === "playing" && last(a).whoseTurn === 2);
    const { nextSeq } = h.app.rooms.get(a.code)!;
    vi.spyOn(h.pool, "connect").mockRejectedValueOnce(new Error("connection lost") as never);
    await waitFor(() => h.app.rooms.get(a.code)!.nextSeq > nextSeq, "the bot's move");
  }, 45_000);
});

describe("a paused game", () => {
  it("goes on without the pause, at full time, after the lock was lost", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const h = instance({ lockCheckMs: 20 });
    await h.start();
    const [a] = await midGame(h);
    expect(await emit(a.socket, "game:pause")).toMatchObject({ ok: true });
    const paused = h.app.rooms.get(a.code)!;
    expect(paused.pauseTimer).toBeDefined();

    await killLockConnection(h.pool);
    // The app is inactive for only a few milliseconds, but the rebuilt room is there to stay.
    await waitFor(() => {
      const room = h.app.rooms.get(a.code);
      return h.app.active && room !== undefined && room !== paused;
    }, "the lock to be lost and taken again");
    expect(paused.pauseTimer).toBeUndefined();
    expect(paused.clockTimer).toBeUndefined();
    const a2 = await h.rejoin(a.code, a.seatToken);
    expect(a2.res).toMatchObject({ ok: true });
    await waitFor(() => a2.states.length > 0, "state");
    expect(last(a2).pause).toBeNull();
    expect(last(a2).clock!.remainingMs).toBeGreaterThan(25_000);
  }, 45_000);
});

describe("the idle sweep", () => {
  it("tells the players the room is closed before it disconnects them", async () => {
    let now = Date.now();
    const h = instance({ now: () => now, sweepMs: 20 });
    await h.start();
    const [a] = (await h.lobbyOf(1)) as [Client];
    const seen: string[] = [];
    a.socket.on("room:closed", () => seen.push("closed"));
    a.socket.on("disconnect", (reason) => seen.push(reason));
    now += 31 * 60_000;
    await waitFor(() => seen.length === 2, "the room to close");
    expect(seen).toEqual(["closed", "io server disconnect"]);
    expect((await h.rejoin(a.code, a.seatToken)).res).toMatchObject({ code: "ROOM_NOT_FOUND" });
  });
});
