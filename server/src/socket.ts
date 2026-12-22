import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Server, Socket } from "socket.io";
import { z } from "zod";
import type { EventStore } from "./db/eventStore";
import type { ErrorCode } from "./errors";
import { isGameOver } from "@tien-len/rules";
import { chooseBotMove } from "./game/bots/index";
import { toBotView } from "./game/bots/view";
import {
  decideAddBot,
  decideJoin,
  decideLeave,
  decidePass,
  decidePlay,
  decideRestart,
  decideStart,
  type Decision,
} from "./game/decide";
import { applyEvent, replay, seatsAfterLeave, type GameEvent, type RoomState } from "./game/events";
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
  /** Whether this instance may serve rooms now. While it may not, every event is refused. */
  isActive: () => boolean;
  rand?: RandomInt;
  now?: () => number;
  /** How long a bot "thinks" before it moves. */
  botDelayMs?: () => number;
}

/** Wait before a bot tries again after a database error. */
const BOT_RETRY_MS = 2000;

/** A human-feeling pause: 600-900 ms. */
export const botDelayMs = (rand: RandomInt = cryptoRandomInt): number => 600 + rand(301);

export interface SocketHandlers {
  /** Schedules the bot of every room where it is a bot's turn (used after recovery). */
  resumeBots(): void;
  /** Cancels pending bot moves; none are scheduled while the instance is not active. */
  stopBots(): void;
  /** Resolves once all work accepted so far is finished. */
  drain(): Promise<void>;
  /** Closes every connection so that clients reconnect and rejoin by themselves. */
  dropConnections(): void;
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
  "game:again": z.object({}).nullish(),
  "room:rejoin": z.strictObject({ code: z.string().max(32), seatToken: z.string().max(128) }),
  "room:addBot": z.strictObject({ difficulty: z.enum(["easy", "medium", "hard"]) }),
  "room:leave": z.object({}).nullish(),
} as const;

type EventName = keyof typeof schemas;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Finds the seat whose stored hash matches the token, comparing every seat in constant time. */
function seatForToken(state: RoomState, seatToken: string): number | undefined {
  const given = Buffer.from(sha256(seatToken), "hex");
  let found: number | undefined;
  for (const p of state.players) {
    if (p.tokenHash === null) continue;
    const stored = Buffer.from(p.tokenHash, "hex");
    if (stored.length === given.length && timingSafeEqual(stored, given)) found = p.seat;
  }
  return found;
}

export function registerSocketHandlers(io: Server, deps: Deps): SocketHandlers {
  const { store, rooms, isActive } = deps;
  const rand = deps.rand ?? cryptoRandomInt;
  const now = deps.now ?? Date.now;
  const botDelay = deps.botDelayMs ?? (() => botDelayMs());
  const inFlight = new Set<Promise<void>>();

  /** Runs `work`, reports its failure, and lets drain() wait for it. */
  function track(work: Promise<void>, onError: (err: unknown) => void): void {
    const job = work.catch(onError).finally(() => inFlight.delete(job));
    inFlight.add(job);
  }

  /**
   * Cuts the connection under the socket. Unlike disconnect(), which tells the client its seat was
   * taken over, this looks like a network drop, so the client reconnects and rejoins.
   */
  function dropConnection(socket: Socket): void {
    const data = socket.data as SocketData;
    data.code = undefined;
    data.seat = undefined;
    socket.conn.close();
  }

  const disconnectedSeats = (room: Room): number[] =>
    room.state.players
      .filter((p) => !p.bot && !p.left && !room.sockets.has(p.seat))
      .map((p) => p.seat);

  async function broadcast(room: Room): Promise<void> {
    const disconnected = disconnectedSeats(room);
    for (const [seat, socket] of room.sockets) {
      socket.emit("state", viewFor(room.state, seat, disconnected, room.gameId));
    }
  }

  /** If it is a bot's turn, queues its move after a short delay. Called inside the room queue. */
  function scheduleBot(room: Room, delayMs?: number): void {
    const game = room.state.game;
    if (!isActive() || rooms.get(room.code) !== room) return;
    if (room.botTimer || room.state.phase !== "playing" || !game) return;
    if (isGameOver(game)) return;
    const seat = game.whoseTurn;
    if (!room.state.players[seat]?.bot) return;
    room.botTimer = setTimeout(() => {
      room.botTimer = undefined;
      track(
        room.run(() => botTurn(room, seat)),
        (err) => {
          console.error("[bot]", err);
          scheduleBot(room, BOT_RETRY_MS);
        },
      );
    }, delayMs ?? botDelay());
  }

  async function botTurn(room: Room, seat: number): Promise<void> {
    const { state } = room;
    const game = state.game;
    if (!isActive() || rooms.get(room.code) !== room) return;
    if (state.phase !== "playing" || !game || game.whoseTurn !== seat) return;
    const player = state.players[seat];
    if (!player?.bot) return;
    const move = chooseBotMove(player.difficulty ?? "easy", toBotView(state, seat));
    const decision =
      move.type === "play" ? decidePlay(state, seat, move.cards) : decidePass(state, seat);
    if (!decision.ok)
      return console.error(`[bot] seat ${seat} chose an illegal move`, decision.code);
    if (!(await commit(room, decision.events))) return console.error("[bot] conflict");
    await broadcast(room);
  }

  /**
   * Rebuilds a room whose memory no longer matches its event log, and sends everyone the result.
   * Called inside the room queue.
   */
  async function reload(room: Room): Promise<void> {
    const events = await store.load(room.gameId);
    const before = room.state.players;
    const seated = [...room.sockets];
    room.state = replay(events);
    room.nextSeq = events.length;
    clearTimeout(room.botTimer);
    room.botTimer = undefined;

    // Seat numbers may have changed, so find each player again by their token.
    room.sockets.clear();
    for (const [oldSeat, socket] of seated) {
      const tokenHash = before[oldSeat]?.tokenHash;
      const player = room.state.players.find((p) => !p.left && p.tokenHash === tokenHash);
      if (tokenHash && player) {
        (socket.data as SocketData).seat = player.seat;
        room.sockets.set(player.seat, socket);
      } else {
        dropConnection(socket); // its rejoin is answered with INVALID_TOKEN
      }
    }
    if (events.at(-1)?.type === "GameAbandoned") {
      rooms.remove(room.code);
      for (const socket of room.sockets.values()) dropConnection(socket);
      return;
    }
    scheduleBot(room);
    await broadcast(room);
  }

  /**
   * Writes the events to Postgres first, then updates memory. On a conflict the log has events
   * this instance does not know: reloads the room and returns false.
   */
  async function commit(room: Room, events: GameEvent[]): Promise<boolean> {
    const result = await store.append(room.gameId, room.nextSeq, events);
    if (!result.ok) {
      await reload(room);
      return false;
    }
    room.state = events.reduce(applyEvent, room.state);
    room.nextSeq = result.nextSeq;
    room.lastActivity = now();
    scheduleBot(room);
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
        if (!isActive()) return fail(ack, "SERVER_STARTING");
        const parsed = schemas[event].safeParse(args[0]);
        if (!parsed.success) return fail(ack, "INVALID_PAYLOAD");
        track(handler(parsed.data as never, ack), (err) => {
          console.error(`[${event}]`, err);
          fail(ack, "DB_ERROR");
        });
      });
    }

    /** Queues `job` in the room, unless the room is gone by the time its turn comes. */
    const inRoom = (room: Room, ack: Ack | undefined, job: () => Promise<void>) =>
      room.run(async () => {
        if (rooms.get(room.code) === room) return job();
        fail(ack, isActive() ? "ROOM_NOT_FOUND" : "SERVER_STARTING");
      });

    /** Runs a decided action for the socket's own room, serialised with the room's other actions. */
    async function act(ack: Ack | undefined, decide: (room: Room, seat: number) => Decision) {
      if (data.code === undefined || data.seat === undefined) return fail(ack, "NOT_IN_ROOM");
      const room = rooms.get(data.code);
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      const seat = data.seat;
      await inRoom(room, ack, async () => {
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
        room.sockets.set(0, socket);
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
      await inRoom(room, ack, async () => {
        const seatToken = randomBytes(32).toString("hex");
        const decision = decideJoin(room.state, p.name, sha256(seatToken));
        if (!decision.ok) return fail(ack, decision.code);
        if (!(await commit(room, decision.events))) return fail(ack, "CONFLICT");
        const seat = room.state.players.length - 1;
        data.code = room.code;
        data.seat = seat;
        room.sockets.set(seat, socket);
        await socket.join(room.code);
        ack?.({ ok: true, seat, seatToken });
        await broadcast(room);
      });
    });

    on("room:rejoin", async (p: z.infer<(typeof schemas)["room:rejoin"]>, ack) => {
      if (data.code !== undefined) return fail(ack, "ALREADY_IN_ROOM");
      const room = rooms.get(p.code.trim().toUpperCase());
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      await inRoom(room, ack, async () => {
        const seat = seatForToken(room.state, p.seatToken);
        if (seat === undefined) return fail(ack, "INVALID_TOKEN");
        const old = room.sockets.get(seat);
        room.sockets.set(seat, socket);
        data.code = room.code;
        data.seat = seat;
        await socket.join(room.code);
        if (old && old !== socket) {
          // Forget the old connection first so its late events and disconnect are ignored.
          // Mutate in place: its handlers hold a reference to this very object.
          const oldData = old.data as SocketData;
          oldData.code = undefined;
          oldData.seat = undefined;
          old.disconnect(true);
        }
        ack?.({ ok: true, seat });
        await broadcast(room);
      });
    });

    on("room:leave", async (_p, ack) => {
      if (data.code === undefined || data.seat === undefined) return fail(ack, "NOT_IN_ROOM");
      const room = rooms.get(data.code);
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      await inRoom(room, ack, async () => {
        const seat = data.seat;
        if (seat === undefined || room.sockets.get(seat) !== socket)
          return fail(ack, "NOT_IN_ROOM");
        const wasLobby = room.state.phase === "lobby";
        const connected = new Set(room.sockets.keys());
        connected.delete(seat);
        const decision = decideLeave(room.state, seat, connected);
        if (!decision.ok) return fail(ack, decision.code);

        const before = room.state.players;
        if (!(await commit(room, decision.events))) return fail(ack, "CONFLICT");
        if (wasLobby) {
          // Seats were renumbered: move every remaining socket to its new seat number.
          const newSeat = seatsAfterLeave(before, seat);
          const moved = [...room.sockets].flatMap(([old, s]) =>
            old === seat ? [] : [[newSeat.get(old) as number, s] as const],
          );
          room.sockets.clear();
          for (const [n, s] of moved) {
            (s.data as SocketData).seat = n;
            room.sockets.set(n, s);
          }
        } else {
          // On the Results screen seat numbers stay; the seat is just marked left.
          room.sockets.delete(seat);
        }
        data.code = undefined;
        data.seat = undefined;
        await socket.leave(room.code);
        ack?.({ ok: true });

        if (room.state.players.every((p) => p.bot || p.left)) {
          clearTimeout(room.botTimer);
          rooms.remove(room.code);
          return;
        }
        await broadcast(room);
      });
    });

    on("room:addBot", (p: z.infer<(typeof schemas)["room:addBot"]>, ack) =>
      act(ack, (room, seat) => decideAddBot(room.state, seat, p.difficulty)),
    );

    on("game:again", (_p, ack) => act(ack, (room, seat) => decideRestart(room.state, seat, rand)));

    socket.on("disconnect", () => {
      const code = data.code;
      const room = code === undefined ? undefined : rooms.get(code);
      if (!room) return;
      track(
        room.run(async () => {
          // Only the seat's current socket counts; a replaced one must not mark it disconnected.
          const seat = data.seat;
          if (seat === undefined || room.sockets.get(seat) !== socket) return;
          room.sockets.delete(seat);
          await broadcast(room);
        }),
        (err) => console.error("[disconnect]", err),
      );
    });

    on("game:start", (_p, ack) => act(ack, (room, seat) => decideStart(room.state, seat, rand)));

    on("game:play", (p: z.infer<(typeof schemas)["game:play"]>, ack) =>
      act(ack, (room, seat) => decidePlay(room.state, seat, p.cards as never)),
    );

    on("game:pass", (_p, ack) => act(ack, (room, seat) => decidePass(room.state, seat)));
  }

  io.on("connection", onConnection);

  return {
    resumeBots() {
      for (const room of rooms.all()) scheduleBot(room);
    },
    stopBots() {
      for (const room of rooms.all()) clearTimeout(room.botTimer);
    },
    async drain() {
      await Promise.all([...inFlight, ...rooms.all().map((room) => room.idle())]);
    },
    dropConnections() {
      for (const socket of io.sockets.sockets.values()) dropConnection(socket);
    },
  };
}
