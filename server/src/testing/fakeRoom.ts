import type { Server } from "socket.io";
import type { EventStore } from "../db/eventStore";
import type { GameEvent } from "../game/events";
import type { StateView, WaitingView } from "../game/view";
import { recoverRooms } from "../recovery";
import { RoomRegistry } from "../rooms";
import { registerSocketHandlers } from "../socket";
import { pickMove } from "./bot";
import { seededRandomInt } from "./prng";

type Ack = { ok: boolean; code?: string; [key: string]: unknown };
type Listener = (...args: unknown[]) => void;

/** The server's end of one connection, driven directly by a test. */
export class FakeClient {
  data = {};
  received: { event: string; payload: unknown }[] = [];
  code = "";
  seatToken = "";
  /** What the server said to its room:join. */
  answer: Ack | undefined;
  private listeners = new Map<string, Listener[]>();
  readonly conn = { close: () => this.drop() };

  on(event: string, listener: Listener) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }
  emit(event: string, payload: unknown) {
    this.received.push({ event, payload });
  }
  async join() {}
  async leave() {}
  disconnect() {
    this.drop();
  }
  drop() {
    for (const listener of this.listeners.get("disconnect") ?? []) listener("transport close");
  }
  async send(event: string, payload?: unknown): Promise<Ack> {
    const [listener] = this.listeners.get(event) ?? [];
    if (!listener) throw new Error(`the server does not listen to ${event}`);
    return new Promise((resolve) => listener(payload, resolve));
  }
  of(event: string) {
    return this.received.filter((r) => r.event === event).map((r) => r.payload);
  }
  get view(): StateView {
    return this.of("state").at(-1) as StateView;
  }
  /** What someone who waits for the next game was sent last. */
  get waiting(): WaitingView {
    return this.of("waiting").at(-1) as WaitingView;
  }
}

/** Event logs in memory, with the same seq check as the real store. */
export class MemoryStore {
  logs = new Map<string, { code: string; events: GameEvent[]; at: number }>();
  /** Set to make the next append fail like a lost database. */
  failNext = false;
  /** While set, appends wait for it: a slow database. */
  gate: Promise<void> | undefined;

  async createGame(code: string, events: readonly GameEvent[]) {
    const id = `game-${this.logs.size}`;
    this.logs.set(id, { code, events: [...events], at: Date.now() });
    return id;
  }
  async append(id: string, seq: number, events: GameEvent | readonly GameEvent[]) {
    await this.gate;
    if (this.failNext) {
      this.failNext = false;
      throw new Error("database is down");
    }
    const log = this.logs.get(id)!;
    if (log.events.length !== seq) return { ok: false as const, conflict: true as const };
    log.events.push(...([events].flat() as GameEvent[]));
    log.at = Date.now();
    return { ok: true as const, nextSeq: log.events.length };
  }
  async load(id: string) {
    return structuredClone(this.logs.get(id)!.events);
  }
  async recoverable() {
    return [...this.logs].map(([gameId, log]) => ({
      gameId,
      roomCode: log.code,
      nextSeq: log.events.length,
      lastActivity: log.at,
    }));
  }
}

/** The real socket handlers without a network or a database, so that fake timers can drive them. */
export function createFakeServer(store = new MemoryStore(), seed = 77) {
  const rooms = new RoomRegistry();
  const sockets = new Map<string, FakeClient>();
  let active = true;
  let connect: (socket: FakeClient) => void = () => undefined;
  const io = {
    on: (_event: string, listener: typeof connect) => void (connect = listener),
    sockets: { sockets },
  };
  const handlers = registerSocketHandlers(io as unknown as Server, {
    store: store as unknown as EventStore,
    rooms,
    isActive: () => active,
    rand: seededRandomInt(seed),
    botDelayMs: () => 700,
  });

  function open() {
    const client = new FakeClient();
    sockets.set(String(sockets.size), client);
    connect(client);
    return client;
  }

  return {
    store,
    rooms,
    handlers,
    open,
    setActive: (value: boolean) => void (active = value),
    async lobby(humans: number, bots = 0) {
      const clients = Array.from({ length: humans }, open);
      const [host, ...guests] = clients as [FakeClient, ...FakeClient[]];
      const made = await host.send("room:create", { name: "P0" });
      host.code = String(made.code);
      host.seatToken = String(made.seatToken);
      for (const [i, guest] of guests.entries()) {
        const joined = await guest.send("room:join", { code: host.code, name: `P${i + 1}` });
        guest.code = host.code;
        guest.seatToken = String(joined.seatToken);
      }
      for (let i = 0; i < bots; i++) await host.send("room:addBot", { difficulty: "easy" });
      return clients;
    },
    /** Joins like a phone with this name; `seatToken` is one it kept from this room. */
    async join(code: string, name: string, seatToken?: string) {
      const client = open();
      client.code = code;
      client.answer = await client.send("room:join", { code, name, seatToken });
      client.seatToken = String(client.answer.seatToken);
      return client;
    },
    async rejoin(old: FakeClient) {
      const client = open();
      client.code = old.code;
      client.seatToken = old.seatToken;
      await client.send("room:rejoin", { code: old.code, seatToken: old.seatToken });
      return client;
    },
    /** A new process on the same event logs. */
    async restart() {
      active = false;
      handlers.stopTimers();
      await handlers.drain();
      const next = createFakeServer(store, seed);
      await recoverRooms(store as unknown as EventStore, next.rooms, Date.now());
      next.handlers.resumeTimers();
      return next;
    },
  };
}

export type FakeServer = ReturnType<typeof createFakeServer>;

/** Makes the move a simple player would make in this seat. */
export function move(client: FakeClient): Promise<Ack> {
  const chosen = pickMove(client.view);
  if (!chosen) throw new Error(`seat ${client.view.seat} has no move`);
  const { turn } = client.view;
  return chosen.type === "play"
    ? client.send("game:play", { cards: chosen.cards, turn })
    : client.send("game:pass", { turn });
}
