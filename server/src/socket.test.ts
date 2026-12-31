import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cardValue } from "@tien-len/rules";
import { createApp, type App } from "./app";
import { createEventStore } from "./db/eventStore";
import { replay } from "./game/events";
import type { StateView } from "./game/view";
import { createTestPool, resetTables, TEST_DATABASE_URL } from "./testing/db";
import { attachBot } from "./testing/bot";
import { seededRandomInt } from "./testing/prng";

interface TestClient {
  socket: Socket;
  states: StateView[];
  errors: { code: string }[];
  seat: number;
  seatToken: string;
}

const pool = createTestPool();
const store = createEventStore(pool);
let app: App;
let url: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    app = createApp({ pool, lockUrl: TEST_DATABASE_URL, rand: seededRandomInt(2024) });
    app.httpServer.listen(0, "127.0.0.1", resolve);
  });
  url = `http://127.0.0.1:${(app.httpServer.address() as AddressInfo).port}`;
  app.start();
  await waitFor(() => app.active, "the app to become active");
});
beforeEach(() => resetTables(pool));
afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

function newSocket() {
  const socket = connect(url, { transports: ["websocket"], forceNew: true });
  sockets.push(socket);
  const states: StateView[] = [];
  const errors: { code: string }[] = [];
  socket.on("state", (v: StateView) => states.push(v));
  socket.on("error", (e: { code: string }) => errors.push(e));
  return { socket, states, errors };
}

const emit = <T = Record<string, unknown>>(socket: Socket, event: string, payload?: unknown) =>
  socket.timeout(5000).emitWithAck(event, payload) as Promise<T & { ok: boolean; code?: string }>;

async function waitFor(cond: () => boolean, what: string, ms = 5000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

async function createRoom(name = "Host") {
  const c = newSocket();
  const res = await emit<{ code: string; seat: number; seatToken: string }>(
    c.socket,
    "room:create",
    { name },
  );
  expect(res.ok).toBe(true);
  return { ...c, seat: res.seat, seatToken: res.seatToken, code: res.code } as TestClient & {
    code: string;
  };
}

async function joinRoom(code: string, name: string): Promise<TestClient> {
  const c = newSocket();
  const res = await emit<{ seat: number; seatToken: string }>(c.socket, "room:join", {
    code,
    name,
  });
  expect(res.ok).toBe(true);
  return { ...c, seat: res.seat, seatToken: res.seatToken };
}

async function lobbyOf(n: number) {
  const host = await createRoom();
  const clients: TestClient[] = [host];
  for (let i = 1; i < n; i++) clients.push(await joinRoom(host.code, `P${i}`));
  return { code: host.code, clients };
}

const last = (c: TestClient) => c.states.at(-1) as StateView;

describe("health", () => {
  it("reports db true when Postgres answers and db false when it does not", async () => {
    const ok = await fetch(`${url}/api/health`).then((r) => r.json());
    expect(ok).toEqual({ ok: true, db: true, active: true });

    const dead = new pg.Pool({
      connectionString: "postgres://x:x@127.0.0.1:1/x",
      connectionTimeoutMillis: 500,
    });
    const deadApp = createApp({ pool: dead, lockUrl: "postgres://x:x@127.0.0.1:1/x" });
    await new Promise<void>((r) => deadApp.httpServer.listen(0, "127.0.0.1", r));
    const port = (deadApp.httpServer.address() as AddressInfo).port;
    const bad = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
    expect(bad).toEqual({ ok: true, db: false, active: false });
    await deadApp.close();
    await dead.end();
  });
});

describe("rooms", () => {
  it("creates a room with a 5-char code and lets others join in seat order", async () => {
    const { code, clients } = await lobbyOf(3);
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    expect(clients.map((c) => c.seat)).toEqual([0, 1, 2]);
    for (const c of clients) expect(c.seatToken).toMatch(/^[0-9a-f]{64}$/);
    await waitFor(() => clients.every((c) => last(c)?.players.length === 3), "lobby state");
    expect(last(clients[1] as TestClient).players.map((p) => p.name)).toEqual(["Host", "P1", "P2"]);
    expect(last(clients[1] as TestClient).seat).toBe(1);
  });

  it("joins with a lowercase code", async () => {
    const host = await createRoom();
    const res = await emit(newSocket().socket, "room:join", {
      code: ` ${host.code.toLowerCase()} `,
      name: "x",
    });
    expect(res.ok).toBe(true);
  });

  it("gives a 5th player ROOM_FULL and a bad code ROOM_NOT_FOUND", async () => {
    const { code } = await lobbyOf(4);
    const fifth = newSocket();
    const full = await emit(fifth.socket, "room:join", { code, name: "Late" });
    expect(full).toMatchObject({ ok: false, code: "ROOM_FULL" });
    await waitFor(() => fifth.errors.length > 0, "error event");
    expect(fifth.errors[0]).toEqual({ code: "ROOM_FULL" });

    const nope = await emit(fifth.socket, "room:join", { code: "ZZZZZ", name: "Late" });
    expect(nope).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });
  });

  it("rejects creating or joining twice; who joins after the start waits", async () => {
    const { code, clients } = await lobbyOf(2);
    expect(await emit(clients[0]!.socket, "room:create", { name: "again" })).toMatchObject({
      code: "ALREADY_IN_ROOM",
    });
    expect(await emit(clients[1]!.socket, "room:join", { code, name: "again" })).toMatchObject({
      code: "ALREADY_IN_ROOM",
    });
    expect((await emit(clients[0]!.socket, "game:start")).ok).toBe(true);
    const late = await emit(newSocket().socket, "room:join", { code, name: "Late" });
    expect(late).toMatchObject({ ok: true });
    expect(late).not.toHaveProperty("seat");
  });

  it("only seat 0 can start, and only with 2 to 4 players", async () => {
    const solo = await createRoom();
    expect(await emit(solo.socket, "game:start")).toMatchObject({
      ok: false,
      code: "NOT_ENOUGH_PLAYERS",
    });
    const { clients } = await lobbyOf(3);
    expect(await emit(clients[1]!.socket, "game:start")).toMatchObject({
      ok: false,
      code: "NOT_HOST",
    });
    expect((await emit(clients[0]!.socket, "game:start")).ok).toBe(true);
    await waitFor(() => clients.every((c) => last(c)?.phase === "playing"), "game start");
    for (const c of clients) {
      expect(last(c).hand).toHaveLength(13);
      expect(last(c).players.map((p) => p.cardCount)).toEqual([13, 13, 13]);
    }
  });

  it("rejects actions from a socket that is not in a room", async () => {
    const c = newSocket();
    expect(await emit(c.socket, "game:pass")).toMatchObject({ ok: false, code: "NOT_IN_ROOM" });
    expect(await emit(c.socket, "game:start")).toMatchObject({ ok: false, code: "NOT_IN_ROOM" });
  });
});

describe("turn order and validation", () => {
  it("rejects an out-of-turn play to that socket only and changes nothing", async () => {
    const { clients } = await lobbyOf(4);
    await emit(clients[0]!.socket, "game:start");
    await waitFor(() => clients.every((c) => last(c)?.phase === "playing"), "game start");
    const turn = last(clients[0]!).whoseTurn as number;
    const offender = clients.find((c) => c.seat !== turn) as TestClient;
    const before = clients.map((c) => c.states.length);

    const res = await emit(offender.socket, "game:play", { cards: [last(offender).hand[0]] });
    expect(res).toMatchObject({ ok: false, code: "NOT_YOUR_TURN" });
    await waitFor(() => offender.errors.length === 1, "error event");
    expect(offender.errors[0]).toEqual({ code: "NOT_YOUR_TURN" });
    expect(clients.filter((c) => c !== offender).every((c) => c.errors.length === 0)).toBe(true);
    expect(clients.map((c) => c.states.length)).toEqual(before);

    const pass = await emit(offender.socket, "game:pass");
    expect(pass).toMatchObject({ ok: false, code: "NOT_YOUR_TURN" });
  });

  it("rejects bad plays with the rules reason code", async () => {
    const { clients } = await lobbyOf(4);
    await emit(clients[0]!.socket, "game:start");
    await waitFor(() => clients.every((c) => last(c)?.phase === "playing"), "game start");
    const leader = clients.find((c) => c.seat === last(clients[0]!).whoseTurn) as TestClient;
    const hand = last(leader).hand;
    const notRequired = hand.find((c) => cardValue(c) !== cardValue(last(leader).requiredCard!))!;
    expect(await emit(leader.socket, "game:play", { cards: [notRequired] })).toMatchObject({
      code: "MUST_INCLUDE_REQUIRED_CARD",
    });
    expect(await emit(leader.socket, "game:pass")).toMatchObject({
      code: "CANNOT_PASS_WHEN_LEADING",
    });
    const foreign = last(clients.find((c) => c !== leader)!).hand[0];
    expect(await emit(leader.socket, "game:play", { cards: [foreign] })).toMatchObject({
      code: "CARDS_NOT_IN_HAND",
    });
    expect(await emit(leader.socket, "game:play", { cards: hand.slice(0, 2) })).toMatchObject({
      ok: false,
    });
  });

  it("game actions in the lobby give GAME_NOT_PLAYING", async () => {
    const { clients } = await lobbyOf(2);
    expect(await emit(clients[0]!.socket, "game:pass")).toMatchObject({ code: "GAME_NOT_PLAYING" });
    expect(
      await emit(clients[0]!.socket, "game:play", { cards: [{ rank: 3, suit: 0 }] }),
    ).toMatchObject({ code: "GAME_NOT_PLAYING" });
  });

  it("answers garbage payloads with INVALID_PAYLOAD and keeps serving", async () => {
    const garbage: [string, unknown][] = [
      ["room:create", undefined],
      ["room:create", 123],
      ["room:create", { name: "" }],
      ["room:create", { name: "x".repeat(21) }],
      ["room:create", { name: "ok", extra: 1 }],
      ["room:join", null],
      ["room:join", { code: 5, name: "x" }],
      ["game:play", { cards: "nope" }],
      ["game:play", { cards: [] }],
      ["game:play", { cards: [{ rank: 99, suit: 0 }] }],
      [
        "game:play",
        {
          cards: [
            { rank: 3, suit: 0 },
            { rank: 3, suit: 0 },
          ],
        },
      ],
      ["game:play", [1, 2, 3]],
      ["game:pass", "x"],
    ];
    for (const [event, payload] of garbage) {
      // a fresh socket each time so the rate limiter does not interfere
      expect(
        await emit(newSocket().socket, event, payload),
        `${event} ${JSON.stringify(payload)}`,
      ).toMatchObject({
        ok: false,
        code: "INVALID_PAYLOAD",
      });
    }
    // also with no ack callback at all
    const c = newSocket();
    c.socket.emit("room:create", { nope: true });
    c.socket.emit("game:play");
    await waitFor(() => c.errors.length >= 2, "error events");
    expect(await fetch(`${url}/api/health`).then((r) => r.json())).toMatchObject({ ok: true });
    expect((await emit(c.socket, "room:create", { name: "Still works" })).ok).toBe(true);
  });

  it("rejects duplicate cards in one play before the reducer runs", async () => {
    const { clients } = await lobbyOf(2);
    await emit(clients[0]!.socket, "game:start");
    await waitFor(() => clients.every((c) => last(c)?.phase === "playing"), "game start");
    const leader = clients.find((c) => c.seat === last(clients[0]!).whoseTurn) as TestClient;
    const card = last(leader).requiredCard!;
    expect(await emit(leader.socket, "game:play", { cards: [card, card] })).toMatchObject({
      code: "INVALID_PAYLOAD",
    });
  });

  it("rate-limits a socket to ~10 events per second", async () => {
    const c = newSocket();
    for (let i = 0; i < 40; i++) c.socket.emit("game:pass");
    await waitFor(() => c.errors.length >= 40, "40 error events");
    const limited = c.errors.filter((e) => e.code === "RATE_LIMITED").length;
    expect(limited).toBeGreaterThanOrEqual(25);
    expect(limited).toBeLessThanOrEqual(30);
  });
});

describe("a full game", () => {
  it("plays to the end; clients only see their own hand; replay equals memory; tokens never stored", async () => {
    const { code, clients } = await lobbyOf(4);

    // Every client plays the smallest legal single or passes whenever it is its turn.
    for (const c of clients) attachBot(c.socket);
    expect((await emit(clients[0]!.socket, "game:start")).ok).toBe(true);
    await waitFor(
      () => clients.every((c) => last(c)?.phase === "finished"),
      "game to finish",
      15000,
    );

    const finalViews = clients.map(last);
    for (const v of finalViews) {
      expect(v.finishOrder).toHaveLength(4);
      expect(new Set(v.finishOrder).size).toBe(4);
      expect(v.whoseTurn).toBeNull();
    }
    expect(new Set(finalViews.map((v) => v.finishOrder.join())).size).toBe(1);

    const room = app.rooms.get(code)!;
    const events = await store.load(room.gameId);
    expect(events[0]!.type).toBe("GameCreated");
    expect(events.at(-1)!.type).toBe("GameFinished");
    expect(replay(events)).toEqual(room.state);

    // Each client only ever saw cards from its own dealt hand (hands only shrink).
    const started = events.find((e) => e.type === "GameStarted");
    if (started?.type !== "GameStarted") throw new Error("no GameStarted event");
    for (const c of clients) {
      const dealt = new Set(started.payload.hands[c.seat]!.map(cardValue));
      for (const v of c.states) {
        expect(v.seat).toBe(c.seat);
        expect(Object.keys(v)).not.toContain("hands");
        for (const card of v.hand) expect(dealt.has(cardValue(card))).toBe(true);
      }
    }

    // Raw seat tokens never reach the database; only their sha256 does.
    for (const c of clients) {
      const raw = await pool.query("SELECT 1 FROM game_events WHERE payload::text LIKE $1", [
        `%${c.seatToken}%`,
      ]);
      expect(raw.rowCount).toBe(0);
      const hash = createHash("sha256").update(c.seatToken).digest("hex");
      const stored = await pool.query(
        "SELECT 1 FROM game_events WHERE type = 'PlayerJoined' AND payload->>'tokenHash' = $1",
        [hash],
      );
      expect(stored.rowCount).toBe(1);
    }
    const status = await pool.query("SELECT status FROM games WHERE id = $1", [room.gameId]);
    expect(status.rows[0].status).toBe("finished");

    // no more actions once finished
    expect(await emit(clients[0]!.socket, "game:pass")).toMatchObject({ ok: false });
  }, 30000);

  it("works the same with 2 and 3 players", async () => {
    for (const n of [2, 3]) {
      const { code, clients } = await lobbyOf(n);
      for (const c of clients) attachBot(c.socket);
      await emit(clients[0]!.socket, "game:start");
      await waitFor(
        () => clients.every((c) => last(c)?.phase === "finished"),
        `${n}-player game`,
        15000,
      );
      expect(last(clients[0]!).finishOrder).toHaveLength(n);
      const room = app.rooms.get(code)!;
      expect(replay(await store.load(room.gameId))).toEqual(room.state);
    }
  }, 30000);
});
