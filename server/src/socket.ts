import { createHash, randomBytes } from "node:crypto";
import type { Server, Socket } from "socket.io";
import { z } from "zod";
import type { EventStore } from "./db/eventStore";
import type { ErrorCode } from "./errors";
import { decideJoin, decidePass, decidePlay, decideStart, type Decision } from "./game/decide";
import { applyEvent, replay, type GameEvent } from "./game/events";
import { generateRoomCode } from "./game/roomCode";
import { cryptoRandomInt, type RandomInt } from "./game/shuffle";
import { viewFor } from "./game/view";
import { TokenBucket } from "./rateLimit";
import { createRoom, type Room, type RoomRegistry } from "./rooms";

export interface SocketData {
  code?: string;
  seat?: number;
}

export interface Deps {
  store: EventStore;
  rooms: RoomRegistry;
  rand?: RandomInt;
  now?: () => number;
}

type Ack = (response: unknown) => void;

const name = z.string().trim().min(1).max(20);
const card = z.strictObject({
  rank: z.number().int().min(3).max(15),
  suit: z.number().int().min(0).max(3),
});
const schemas = {
  "room:create": z.strictObject({ name }),
  "room:join": z.strictObject({ code: z.string().max(32), name }),
  "game:start": z.object({}).nullish(),
  "game:play": z.strictObject({
    cards: z
      .array(card)
      .min(1)
      .max(13)
      .refine((cs) => new Set(cs.map((c) => c.rank * 4 + c.suit)).size === cs.length),
  }),
  "game:pass": z.object({}).nullish(),
} as const;

type EventName = keyof typeof schemas;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function registerSocketHandlers(io: Server, deps: Deps): void {
  const { store, rooms } = deps;
  const rand = deps.rand ?? cryptoRandomInt;
  const now = deps.now ?? Date.now;

  async function broadcast(room: Room): Promise<void> {
    for (const s of await io.in(room.code).fetchSockets()) {
      const seat = (s.data as SocketData).seat;
      if (seat !== undefined) s.emit("state", viewFor(room.state, seat));
    }
  }

  /** Writes the events to Postgres first, then updates memory. Returns false on a DB conflict. */
  async function commit(room: Room, events: GameEvent[]): Promise<boolean> {
    const result = await store.append(room.gameId, room.nextSeq, events);
    if (!result.ok) return false;
    room.state = events.reduce(applyEvent, room.state);
    room.nextSeq = result.nextSeq;
    room.lastActivity = now();
    return true;
  }

  function onConnection(socket: Socket): void {
    const data = socket.data as SocketData;
    const bucket = new TokenBucket(10, 10);

    const fail = (ack: Ack | undefined, code: ErrorCode) => {
      socket.emit("error", { code });
      ack?.({ ok: false, code });
    };

    /** Validates, rate-limits and never lets an exception escape. */
    function on(
      event: EventName,
      handler: (payload: never, ack: Ack | undefined) => Promise<void>,
    ): void {
      socket.on(event, (...args: unknown[]) => {
        const last = args.at(-1);
        const ack = typeof last === "function" ? (args.pop() as Ack) : undefined;
        if (!bucket.take()) return fail(ack, "RATE_LIMITED");
        const parsed = schemas[event].safeParse(args[0]);
        if (!parsed.success) return fail(ack, "INVALID_PAYLOAD");
        handler(parsed.data as never, ack).catch((err: unknown) => {
          console.error(`[${event}]`, err);
          fail(ack, "DB_ERROR");
        });
      });
    }

    /** Runs a decided action for the socket's own room, serialised with the room's other actions. */
    async function act(ack: Ack | undefined, decide: (room: Room, seat: number) => Decision) {
      if (data.code === undefined || data.seat === undefined) return fail(ack, "NOT_IN_ROOM");
      const room = rooms.get(data.code);
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      const seat = data.seat;
      await room.run(async () => {
        const decision = decide(room, seat);
        if (!decision.ok) return fail(ack, decision.code);
        if (!(await commit(room, decision.events))) return fail(ack, "CONFLICT");
        ack?.({ ok: true });
        await broadcast(room);
      });
    }

    on("room:create", async (p: z.infer<(typeof schemas)["room:create"]>, ack) => {
      if (data.code !== undefined) return fail(ack, "ALREADY_IN_ROOM");
      const code = generateRoomCode((c) => rooms.has(c));
      rooms.reserve(code);
      try {
        const seatToken = randomBytes(32).toString("hex");
        const events: GameEvent[] = [
          { type: "GameCreated", payload: {} },
          {
            type: "PlayerJoined",
            payload: { seat: 0, name: p.name, tokenHash: sha256(seatToken) },
          },
        ];
        const gameId = await store.createGame(code, events);
        const room = createRoom({
          gameId,
          code,
          state: replay(events),
          nextSeq: events.length,
          now: now(),
        });
        rooms.add(room);
        data.code = code;
        data.seat = 0;
        await socket.join(code);
        ack?.({ ok: true, code, seat: 0, seatToken });
        await broadcast(room);
      } catch (err) {
        rooms.release(code);
        throw err;
      }
    });

    on("room:join", async (p: z.infer<(typeof schemas)["room:join"]>, ack) => {
      if (data.code !== undefined) return fail(ack, "ALREADY_IN_ROOM");
      const room = rooms.get(p.code.trim().toUpperCase());
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      await room.run(async () => {
        const seatToken = randomBytes(32).toString("hex");
        const decision = decideJoin(room.state, p.name, sha256(seatToken));
        if (!decision.ok) return fail(ack, decision.code);
        if (!(await commit(room, decision.events))) return fail(ack, "CONFLICT");
        const seat = room.state.players.length - 1;
        data.code = room.code;
        data.seat = seat;
        await socket.join(room.code);
        ack?.({ ok: true, seat, seatToken });
        await broadcast(room);
      });
    });

    on("game:start", (_p, ack) => act(ack, (room, seat) => decideStart(room.state, seat, rand)));

    on("game:play", (p: z.infer<(typeof schemas)["game:play"]>, ack) =>
      act(ack, (room, seat) => decidePlay(room.state, seat, p.cards as never)),
    );

    on("game:pass", (_p, ack) => act(ack, (room, seat) => decidePass(room.state, seat)));
  }

  io.on("connection", onConnection);
}
