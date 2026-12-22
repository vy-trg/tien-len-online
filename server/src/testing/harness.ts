import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { expect } from "vitest";
import { createApp, type App, type AppOptions } from "../app";
import { createEventStore } from "../db/eventStore";
import type { StateView } from "../game/view";
import { createTestPool } from "./db";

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

/** One app on a random port, one pool, and helpers to open clients against it. */
export function createHarness(options: Partial<AppOptions> = {}) {
  const pool = createTestPool();
  const store = createEventStore(pool);
  const sockets: Socket[] = [];
  let app!: App;
  let url = "";

  async function start(overrides: Partial<AppOptions> = {}, recover = false) {
    app = createApp({ pool, ...options, ...overrides });
    if (recover) await app.recover();
    await new Promise<void>((resolve) => app.httpServer.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(app.httpServer.address() as AddressInfo).port}`;
  }

  /** Closes the app gracefully and starts a new one on the same database, as index.ts does. */
  async function restart(overrides: Partial<AppOptions> = {}) {
    await app.close();
    for (const s of sockets.splice(0)) s.disconnect();
    await start(overrides, true);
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
        clearTimeout(room.botTimer); // after idle: a running move may have armed a new timer
      }
    },
    async stop() {
      await app.close();
      await pool.end();
    },
  };
}
