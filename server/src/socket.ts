import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Server, Socket } from "socket.io";
import { z } from "zod";
import type { EventStore } from "./db/eventStore";
import type { ErrorCode } from "./errors";
import { isGameOver, nobodyHasPlayed, type GameState } from "@tien-len/rules";
import { chooseBotMove } from "./game/bots/index";
import { toBotView } from "./game/bots/view";
import {
  decideAddBot,
  decideAuto,
  decideJoin,
  decideLeave,
  decidePass,
  decidePlay,
  decideRestart,
  decideSetMatch,
  decideSetTimer,
  decideStart,
  type Decision,
} from "./game/decide";
import {
  applyEvents,
  DEFAULT_TURN_SECONDS,
  replay,
  replayProgress,
  seatsAfterLeave,
  TURN_SECONDS,
  type GameEvent,
  type RoomState,
} from "./game/events";
import { generateRoomCode } from "./game/roomCode";
import { cryptoRandomInt, type RandomInt } from "./game/shuffle";
import { viewFor, type LiveView } from "./game/view";
import { TokenBucket } from "./rateLimit";
import { createRoom, type Pause, type Room, type RoomRegistry, type TurnClock } from "./rooms";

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

/** Wait before a bot move or an automatic play is tried again after a database error. */
const RETRY_MS = 2000;
/** Extra time for a play that was sent in time but is still on its way. */
const NETWORK_GRACE_MS = 1000;
/** The least a player gets when a stopped clock goes on. */
const MIN_RESUME_MS = 10_000;
const PAUSE_MS = 5 * 60_000;
/** How long a pause outlives the connection of the player who paused. */
const PAUSE_AWAY_MS = 30_000;
const MAX_PAUSES = 3;

/** A human-feeling pause: 600-900 ms. */
export const botDelayMs = (rand: RandomInt = cryptoRandomInt): number => 600 + rand(301);

/** Added before the first move of a game: the players still see the cards being dealt. */
const DEAL_MS = 1400;
/** What a bot waits before it moves, unless tests set the delay. */
export const botWaitMs = (game: GameState, rand?: RandomInt): number =>
  botDelayMs(rand) + (nobodyHasPlayed(game) ? DEAL_MS : 0);

export interface SocketHandlers {
  /** Starts what every room is waiting for: a bot or a turn clock (used after recovery). */
  resumeTimers(): void;
  /** Cancels all room timers; none are started while the instance is not active. */
  stopTimers(): void;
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
/**
 * The turn the player was looking at. Optional for now, so that tabs opened before it existed keep
 * working; make it required once those are gone.
 */
const turn = z.number().int().min(0).optional();
const schemas = {
  "room:create": z.strictObject({ name }),
  "room:join": z.strictObject({ code: z.string().max(32), name }),
  "game:start": z.object({}).nullish(),
  "game:play": z.strictObject({
    turn,
    cards: z
      .array(card)
      .min(1)
      .max(13)
      .refine((cs) => new Set(cs.map((c) => c.rank * 4 + c.suit)).size === cs.length),
  }),
  "game:pass": z.object({ turn }).nullish(),
  "game:again": z.object({}).nullish(),
  "room:rejoin": z.strictObject({ code: z.string().max(32), seatToken: z.string().max(128) }),
  "room:addBot": z.strictObject({ difficulty: z.enum(["easy", "medium", "hard"]) }),
  "room:leave": z.object({}).nullish(),
  "room:setTimer": z.strictObject({ seconds: z.literal([...TURN_SECONDS, null]) }),
  "room:setMatch": z.strictObject({ target: z.literal([10, null]) }),
  "room:sync": z.object({}).nullish(),
  "game:pause": z.object({}).nullish(),
  "game:resume": z.object({}).nullish(),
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
  const botDelay = deps.botDelayMs ?? botWaitMs;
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

  const timeLeft = ({ leftMs, startedAt }: TurnClock): number =>
    startedAt === null ? leftMs : Math.max(0, leftMs - (now() - startedAt));

  const pauseEnd = ({ endsAt, awayEndsAt }: Pause): number =>
    Math.min(endsAt, awayEndsAt ?? Infinity);

  function live({ clock, pause, state, turn }: Room): LiveView {
    return {
      turn: state.phase === "playing" ? turn : null,
      clock: clock ? { remainingMs: timeLeft(clock), totalMs: clock.totalMs } : null,
      pause: pause ? { seat: pause.seat, remainingMs: Math.max(0, pauseEnd(pause) - now()) } : null,
    };
  }

  function sendState(room: Room, seat: number, socket: Socket): void {
    const view = viewFor(room.state, seat, disconnectedSeats(room), room.gameId, live(room));
    socket.emit("state", view);
  }

  async function broadcast(room: Room): Promise<void> {
    for (const [seat, socket] of room.sockets) sendState(room, seat, socket);
  }

  const isServed = (room: Room): boolean => isActive() && rooms.get(room.code) === room;

  /**
   * Makes the timers match the room. Called inside the room queue after anything they depend on
   * changed: the turn, a pause, or who is connected.
   */
  function syncTimers(room: Room): void {
    scheduleBot(room);
    syncClock(room);
  }

  /** The clock runs on a human's turn, unless the game is paused or no human is connected. */
  function syncClock(room: Room): void {
    const { game, phase, turnSeconds, players } = room.state;
    const human = game && !isGameOver(game) && !players[game.whoseTurn]?.bot;
    if (!isServed(room) || phase !== "playing" || !turnSeconds || !human) {
      clearTimeout(room.clockTimer);
      room.clock = undefined;
      return;
    }
    const totalMs = turnSeconds * 1000;
    const known = room.clock?.turn === room.turn ? room.clock : undefined;
    const run = !room.pause && room.sockets.size > 0;
    if (known && run === (known.startedAt !== null)) return;

    clearTimeout(room.clockTimer);
    const left = known ? timeLeft(known) : totalMs;
    const clock: TurnClock = {
      turn: room.turn,
      totalMs,
      leftMs: run ? Math.max(left, MIN_RESUME_MS) : left,
      startedAt: run ? now() : null,
    };
    room.clock = clock;
    if (run) armTimeout(room, clock, clock.leftMs + NETWORK_GRACE_MS);
  }

  function armTimeout(room: Room, clock: TurnClock, ms: number): void {
    room.clockTimer = setTimeout(() => {
      track(
        room.run(() => timeUp(room, clock)),
        (err) => {
          console.error("[timer]", err);
          if (isServed(room) && room.clock === clock) armTimeout(room, clock, RETRY_MS);
        },
      );
    }, ms);
  }

  /** Moves for a player whose time ran out, unless a play or a pause came first. */
  async function timeUp(room: Room, clock: TurnClock): Promise<void> {
    if (!isServed(room) || room.clock !== clock) return;
    const decision = decideAuto(room.state);
    if (!decision.ok) return console.error("[timer] no automatic move", decision.code);
    if (!(await commit(room, decision.events))) return console.error("[timer] conflict");
    await broadcast(room);
    const [event] = decision.events;
    if (event?.type !== "Played" && event?.type !== "Passed") return;
    const cards = event.type === "Played" ? event.payload.cards : null;
    for (const socket of room.sockets.values()) {
      socket.emit("turn:auto", { seat: event.payload.seat, cards });
    }
  }

  /** Starts, changes or (with undefined) ends the pause. Called inside the room queue. */
  function setPause(room: Room, pause: Pause | undefined): void {
    clearTimeout(room.pauseTimer);
    room.pause = isServed(room) ? pause : undefined;
    // Several pauses in a row can take longer than the idle limit, but the room is in use.
    room.lastActivity = now();
    if (room.pause) {
      clearTimeout(room.botTimer);
      room.botTimer = undefined;
      room.pauseTimer = setTimeout(
        () => {
          track(
            room.run(async () => {
              if (!isServed(room) || room.pause !== pause) return;
              setPause(room, undefined);
              await broadcast(room);
            }),
            (err) => console.error("[pause]", err),
          );
        },
        pauseEnd(room.pause) - now(),
      );
    }
    syncTimers(room);
  }

  /** The player who paused has a limited time to come back. */
  function connectionChanged(room: Room, seat: number): void {
    if (room.pause?.seat === seat) {
      const awayEndsAt = room.sockets.has(seat) ? null : now() + PAUSE_AWAY_MS;
      setPause(room, { ...room.pause, awayEndsAt });
    }
    syncTimers(room);
  }

  /** If it is a bot's turn, queues its move after a short delay. Called inside the room queue. */
  function scheduleBot(room: Room, delayMs?: number): void {
    const game = room.state.game;
    if (!isServed(room) || room.pause) return;
    if (room.state.phase !== "playing" || !game) {
      // Someone leaving can end the game while a bot is "thinking".
      clearTimeout(room.botTimer);
      room.botTimer = undefined;
      return;
    }
    if (room.botTimer) return;
    if (isGameOver(game)) return;
    const seat = game.whoseTurn;
    if (!room.state.players[seat]?.bot) return;
    const waitMs = delayMs ?? botDelay(game);
    room.botTimer = setTimeout(() => {
      room.botTimer = undefined;
      track(
        room.run(() => botTurn(room, seat)),
        (err) => {
          console.error("[bot]", err);
          scheduleBot(room, RETRY_MS);
        },
      );
    }, waitMs);
  }

  async function botTurn(room: Room, seat: number): Promise<void> {
    const { state } = room;
    const game = state.game;
    if (!isServed(room) || room.pause) return;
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
    Object.assign(room, replayProgress(events));
    room.nextSeq = events.length;
    room.stopTimers();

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
    syncTimers(room);
    await broadcast(room);
  }

  /** Seats were renumbered. The connection of a seat that is not in `newSeat` is forgotten. */
  function moveSockets(room: Room, newSeat: ReadonlyMap<number, number>): void {
    const before = [...room.sockets];
    room.sockets.clear();
    for (const [old, socket] of before) {
      const seat = newSeat.get(old);
      if (seat === undefined) continue;
      (socket.data as SocketData).seat = seat;
      room.sockets.set(seat, socket);
    }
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
    Object.assign(room, applyEvents(room, events, room.nextSeq));
    room.nextSeq = result.nextSeq;
    room.lastActivity = now();
    for (const event of events) {
      if (event.type !== "GameStarted") continue;
      room.pausesUsed.clear();
      const { seats } = event.payload;
      if (seats) moveSockets(room, new Map(seats.map((old, seat) => [old, seat])));
    }
    syncTimers(room);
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
      await inRoom(room, ack, async () => {
        // Read only now: an earlier job may have given the seat to a bot or another number.
        const { seat } = data;
        if (seat === undefined) return fail(ack, "NOT_IN_ROOM");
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
          { type: "GameCreated", payload: { turnSeconds: DEFAULT_TURN_SECONDS } },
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
        connectionChanged(room, seat);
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
        const { phase } = room.state;
        const connected = new Set(room.sockets.keys());
        connected.delete(seat);
        const decision = decideLeave(room.state, seat, connected);
        if (!decision.ok) return fail(ack, decision.code);

        const before = room.state.players;
        if (!(await commit(room, decision.events))) return fail(ack, "CONFLICT");
        if (phase === "lobby") {
          moveSockets(room, seatsAfterLeave(before, seat));
        } else {
          room.sockets.delete(seat);
        }
        data.code = undefined;
        data.seat = undefined;
        await socket.leave(room.code);
        ack?.({ ok: true });

        if (room.state.players.every((p) => p.bot || p.left)) {
          rooms.remove(room.code);
          return;
        }
        const pauseEnds = room.pause?.seat === seat || room.state.phase !== "playing";
        if (room.pause && pauseEnds) setPause(room, undefined);
        else syncTimers(room); // the clock stops if nobody is connected any more
        await broadcast(room);
        if (phase !== "playing") return;
        const news = { name: before[seat]?.name };
        for (const other of room.sockets.values()) other.emit("player:left", news);
      });
    });

    on("room:addBot", (p: z.infer<(typeof schemas)["room:addBot"]>, ack) =>
      act(ack, (room, seat) => decideAddBot(room.state, seat, p.difficulty)),
    );

    on("room:setTimer", (p: z.infer<(typeof schemas)["room:setTimer"]>, ack) =>
      act(ack, (room, seat) => decideSetTimer(room.state, seat, p.seconds)),
    );

    on("room:setMatch", (p: z.infer<(typeof schemas)["room:setMatch"]>, ack) =>
      act(ack, (room, seat) => decideSetMatch(room.state, seat, p.target)),
    );

    /** Runs `job` in the queue of the socket's own room, for what is not in the event log. */
    async function inOwnRoom(ack: Ack | undefined, job: (room: Room, seat: number) => void) {
      if (data.code === undefined || data.seat === undefined) return fail(ack, "NOT_IN_ROOM");
      const room = rooms.get(data.code);
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      await inRoom(room, ack, async () => {
        if (data.seat === undefined) return fail(ack, "NOT_IN_ROOM");
        job(room, data.seat);
      });
    }

    // For a phone that was asleep: what it received before may be out of date.
    on("room:sync", (_p, ack) =>
      inOwnRoom(ack, (room, seat) => {
        sendState(room, seat, socket);
        ack?.({ ok: true });
      }),
    );

    on("game:pause", (_p, ack) =>
      inOwnRoom(ack, (room, seat) => {
        const { phase, game } = room.state;
        if (phase !== "playing" || !game) return fail(ack, "GAME_NOT_PLAYING");
        if (room.pause) return fail(ack, "GAME_PAUSED");
        if (game.finished.includes(seat)) return fail(ack, "PAUSE_NOT_ALLOWED");
        const used = room.pausesUsed.get(seat) ?? 0;
        if (used >= MAX_PAUSES) return fail(ack, "PAUSE_LIMIT");
        room.pausesUsed.set(seat, used + 1);
        setPause(room, { seat, endsAt: now() + PAUSE_MS, awayEndsAt: null });
        // The disconnect may have been handled while this request waited in the queue.
        if (!room.sockets.has(seat)) connectionChanged(room, seat);
        ack?.({ ok: true });
        void broadcast(room);
      }),
    );

    on("game:resume", (_p, ack) =>
      inOwnRoom(ack, (room, seat) => {
        // Not an error: it may have ended by itself a moment ago.
        if (!room.pause) return ack?.({ ok: true });
        if (room.pause.seat !== seat) return fail(ack, "NOT_YOUR_PAUSE");
        setPause(room, undefined);
        ack?.({ ok: true });
        void broadcast(room);
      }),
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
          connectionChanged(room, seat);
          await broadcast(room);
        }),
        (err) => console.error("[disconnect]", err),
      );
    });

    /** Refuses a move that arrives after its turn, even if it is the same player's turn again. */
    function decideMove(room: Room, turn: number | undefined, decide: () => Decision): Decision {
      if (turn !== undefined && turn !== room.turn) return { ok: false, code: "TURN_OVER" };
      return room.pause ? { ok: false, code: "GAME_PAUSED" } : decide();
    }

    on("game:start", (_p, ack) => act(ack, (room, seat) => decideStart(room.state, seat, rand)));

    on("game:play", (p: z.infer<(typeof schemas)["game:play"]>, ack) =>
      act(ack, (room, seat) =>
        decideMove(room, p.turn, () => decidePlay(room.state, seat, p.cards as never)),
      ),
    );

    on("game:pass", (p: z.infer<(typeof schemas)["game:pass"]>, ack) =>
      act(ack, (room, seat) => decideMove(room, p?.turn, () => decidePass(room.state, seat))),
    );
  }

  io.on("connection", onConnection);

  return {
    resumeTimers() {
      for (const room of rooms.all()) syncTimers(room);
    },
    stopTimers() {
      for (const room of rooms.all()) room.stopTimers();
    },
    async drain() {
      await Promise.all([...inFlight, ...rooms.all().map((room) => room.idle())]);
    },
    dropConnections() {
      for (const socket of io.sockets.sockets.values()) dropConnection(socket);
    },
  };
}
