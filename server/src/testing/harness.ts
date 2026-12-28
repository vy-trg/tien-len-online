import type { AddressInfo } from "node:net";
import type pg from "pg";
import { io as connect, type Socket } from "socket.io-client";
import { expect } from "vitest";
import { createApp, type App, type AppOptions } from "../app";
import { createEventStore } from "../db/eventStore";
import { INSTANCE_LOCK_KEY } from "../db/instanceLock";
import type { StateView } from "../game/view";
import { pickMove } from "./bot";
import { createTestPool, TEST_DATABASE_URL } from "./db";

export interface Client {
  socket: Socket;
  states: StateView[];
  errors: { code: string }[];
  seat: number;
  seatToken: string;
  code: string;
}

export type Ack<T = Record<string, unknown>> = T & { ok: boolean; code?: string };

export const emit = <T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  payload?: unknown,
) => socket.timeout(5000).emitWithAck(event, payload) as Promise<Ack<T>>;

export async function waitFor(cond: () => boolean, what: string, ms = 5000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

export const last = (c: Pick<Client, "states">) => c.states.at(-1) as StateView;

/** What must be the same before and after a restart: everything but the time left in the turn. */
export const lasting = (c: Pick<Client, "states">) => {
  const { clock, ...view } = last(c);
  return { ...view, totalMs: clock?.totalMs };
};

const isTurnOf = (c: Pick<Client, "states">) =>
  last(c).phase === "playing" && last(c).whoseTurn === last(c).seat;

/** Plays for the humans, one move at a time, until `done`. Unlike attachBot, it can stop mid-game. */
export async function playUntil(players: Pick<Client, "socket" | "states">[], done: () => boolean) {
  const end = Date.now() + 15_000;
  while (!done()) {
    if (Date.now() > end) throw new Error("playUntil timed out");
    const c = players.find(isTurnOf);
    if (!c) {
      await new Promise((r) => setTimeout(r, 5));
      continue;
    }
    const seen = c.states.length;
    const move = pickMove(last(c))!;
    const ack =
      move.type === "play"
        ? await emit(c.socket, "game:play", { cards: move.cards })
        : await emit(c.socket, "game:pass");
    expect(ack).toMatchObject({ ok: true });
    await waitFor(() => c.states.length > seen, "state after a move");
    await new Promise((r) => setTimeout(r, 60)); // stay under the per-socket rate limit
  }
}

/** Drops the connection holding the instance lock, as a database restart or network cut would. */
export async function killLockConnection(pool: pg.Pool) {
  const { rowCount } = await pool.query(
    `SELECT pg_terminate_backend(pid) FROM pg_locks
      WHERE locktype = 'advisory' AND granted AND objid = $1
        AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    [INSTANCE_LOCK_KEY],
  );
  expect(rowCount).toBe(1);
}

/** One app on a random port, one pool, and helpers to open clients against it. */
export function createHarness(options: Partial<AppOptions> = {}) {
  const pool = createTestPool();
  const store = createEventStore(pool);
  const sockets: Socket[] = [];
  let app!: App;
  let url = "";

  /** Listens at once, as index.ts does. `wait: false` returns before the app is active. */
  async function start(overrides: Partial<AppOptions> = {}, { wait = true } = {}) {
    app = createApp({
      pool,
      lockUrl: TEST_DATABASE_URL,
      lockRetryMs: 20,
      ...options,
      ...overrides,
    });
    await new Promise<void>((resolve) => app.httpServer.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(app.httpServer.address() as AddressInfo).port}`;
    app.start();
    if (wait) await waitFor(() => app.active, "the app to become active");
  }

  /** Closes the app gracefully and starts a new one on the same database, as index.ts does. */
  async function restart(overrides: Partial<AppOptions> = {}) {
    await app.close();
    for (const s of sockets.splice(0)) s.disconnect();
    await start(overrides);
  }

  function open() {
    const socket = connect(url, { transports: ["websocket"], forceNew: true });
    sockets.push(socket);
    const states: StateView[] = [];
    const errors: { code: string }[] = [];
    socket.on("state", (v: StateView) => states.push(v));
    socket.on("error", (e: { code: string }) => errors.push(e));
    return { socket, states, errors };
  }

  async function create(name = "Host"): Promise<Client> {
    const c = open();
    const res = await emit<{ code: string; seat: number; seatToken: string }>(
      c.socket,
      "room:create",
      { name },
    );
    expect(res.ok).toBe(true);
    return { ...c, seat: res.seat, seatToken: res.seatToken, code: res.code };
  }

  async function join(code: string, name: string): Promise<Client> {
    const c = open();
    const res = await emit<{ seat: number; seatToken: string }>(c.socket, "room:join", {
      code,
      name,
    });
    expect(res.ok).toBe(true);
    return { ...c, seat: res.seat, seatToken: res.seatToken, code };
  }

  async function lobbyOf(n: number): Promise<Client[]> {
    const host = await create("P0");
    const all = [host];
    for (let i = 1; i < n; i++) all.push(await join(host.code, `P${i}`));
    await waitFor(() => all.every((c) => last(c)?.players.length === n), "lobby state");
    return all;
  }

  /** A new socket that takes over `seatToken`'s seat. */
  async function rejoin(code: string, seatToken: string) {
    const c = open();
    const res = await emit<{ seat: number }>(c.socket, "room:rejoin", { code, seatToken });
    return { ...c, res };
  }

  return {
    pool,
    store,
    start,
    restart,
    open,
    create,
    join,
    lobbyOf,
    rejoin,
    get app() {
      return app;
    },
    get url() {
      return url;
    },
    /** Disconnects every client and ends their rooms, so no bot writes after the next truncate. */
    async closeSockets() {
      for (const s of sockets.splice(0)) s.disconnect();
      for (const room of app.rooms.all()) {
        app.rooms.remove(room.code); // a bot turn already queued now does nothing
        await room.idle();
        room.stopTimers(); // after idle: a running move may have armed a new timer
      }
    },
    async stop() {
      await app.close();
      await pool.end();
    },
  };
}
