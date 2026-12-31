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
  decidePickBot,
  decidePlay,
  decideRestart,
  decideSetMatch,
  decideSetTimer,
  decideStart,
  decideStopWaiting,
  type Decision,
} from "./game/decide";
import {
  applyEvents,
  DEFAULT_TURN_SECONDS,
  replay,
  replayProgress,
  humansIn,
  MAX_PLAYERS,
  TURN_SECONDS,
  type GameEvent,
  type Place,
  type RoomState,
} from "./game/events";
import { generateRoomCode } from "./game/roomCode";
import { cryptoRandomInt, type RandomInt } from "./game/shuffle";
import { viewFor, waitingViewFor, type LiveView } from "./game/view";
import { TokenBucket } from "./rateLimit";
import { createRoom, type Pause, type Room, type RoomRegistry, type TurnClock } from "./rooms";

export interface SocketData {
  code?: string;
  /** Set together with `code`. */
  place?: Place;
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
  /** `seatToken`: the one they had in this room when they left it. */
  "room:join": z.strictObject({
    code: z.string().max(32),
    name,
    seatToken: z.string().max(128).optional(),
  }),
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
  "room:pickBot": z.strictObject({
    waiting: z.number().int().min(0),
    seat: z
      .number()
      .int()
      .min(0)
      .max(MAX_PLAYERS - 1),
  }),
  "room:leave": z.object({}).nullish(),
  "room:setTimer": z.strictObject({ seconds: z.literal([...TURN_SECONDS, null]) }),
  "room:setMatch": z.strictObject({ target: z.literal([10, null]) }),
  "room:sync": z.object({}).nullish(),
  "game:pause": z.object({}).nullish(),
  "game:resume": z.object({}).nullish(),
} as const;

type EventName = keyof typeof schemas;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Finds the entry whose hash matches the token, comparing every one in constant time. */
function matching<T>(entries: readonly (readonly [string | null | undefined, T])[], token: string) {
  const given = Buffer.from(sha256(token), "hex");
  let found: T | undefined;
  for (const [hash, entry] of entries) {
    if (!hash) continue;
    const stored = Buffer.from(hash, "hex");
    if (stored.length === given.length && timingSafeEqual(stored, given)) found = entry;
  }
  return found;
}

/** Everyone in the room who has a token, and where they are. */
const placesByHash = ({ players, waiting }: RoomState): (readonly [string | null, Place])[] => [
  ...players.map((p) => [p.tokenHash, p.seat] as const),
  ...waiting.map((w) => [w.tokenHash, { waiting: w.id }] as const),
];

const placeOfHash = (state: RoomState, tokenHash: string): Place | undefined =>
  placesByHash(state).find(([hash]) => hash === tokenHash)?.[1];

/** The hash of a token that someone left this room with, or that brought someone back to it. */
const knownHash = ({ players, waiting, former }: RoomState, token: string): string | undefined =>
  matching(
    [
      ...former.map((f) => f.tokenHash),
      ...players.map((p) => p.cameWith),
      ...waiting.map((w) => w.cameWith),
    ].map((hash) => [hash, hash] as const),
    token,
  );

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
    data.place = undefined;
    socket.conn.close();
  }

  const disconnectedSeats = (room: Room): number[] =>
    room.state.players
      .filter((p) => !p.bot && !p.left && !room.sockets.has(p.seat))
      .map((p) => p.seat);

  const everySocket = (room: Room) => [...room.sockets.values(), ...room.waiterSockets.values()];

  const socketAt = (room: Room, place: Place): Socket | undefined =>
    typeof place === "number" ? room.sockets.get(place) : room.waiterSockets.get(place.waiting);

  function forget(room: Room, place: Place): void {
    if (typeof place === "number") room.sockets.delete(place);
    else room.waiterSockets.delete(place.waiting);
  }

  function put(room: Room, place: Place, socket: Socket): void {
    const data = socket.data as SocketData;
    data.code = room.code;
    data.place = place;
    if (typeof place === "number") room.sockets.set(place, socket);
    else room.waiterSockets.set(place.waiting, socket);
  }

  /** Makes `socket` the only connection of this place. */
  async function connectTo(room: Room, place: Place, socket: Socket): Promise<void> {
    const old = socketAt(room, place);
    put(room, place, socket);
    await socket.join(room.code);
    if (old && old !== socket) {
      // Forget the old connection first so its late events and disconnect are ignored.
      // Mutate in place: its handlers hold a reference to this very object.
      const oldData = old.data as SocketData;
      oldData.code = undefined;
      oldData.place = undefined;
      old.disconnect(true);
    }
    connectionChanged(room, place);
  }

  /**
   * Seat numbers changed or people who waited got a seat: finds each connection its place again by
   * the token. Returns the connections of those who are not in the room any more.
   */
  function reseat(room: Room, before: RoomState): Socket[] {
    const hashes = placesByHash(before).flatMap(([hash, place]) => {
      const socket = socketAt(room, place);
      return socket ? [{ hash, socket }] : [];
    });
    room.sockets.clear();
    room.waiterSockets.clear();
    const gone: Socket[] = [];
    for (const { hash, socket } of hashes) {
      const place = hash === null ? undefined : placeOfHash(room.state, hash);
      if (place === undefined) gone.push(socket);
      else put(room, place, socket);
    }
    return gone;
  }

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

  function sendState(room: Room, place: Place, socket: Socket): void {
    const { state, gameId } = room;
    const away = disconnectedSeats(room);
    const waiters = new Set(room.waiterSockets.keys());
    if (typeof place === "number") {
      socket.emit("state", viewFor(state, place, away, gameId, live(room), waiters));
    } else {
      socket.emit("waiting", waitingViewFor(state, place.waiting, away, gameId, waiters));
    }
  }

  async function broadcast(room: Room): Promise<void> {
    for (const [seat, socket] of room.sockets) sendState(room, seat, socket);
    for (const [waiting, socket] of room.waiterSockets) sendState(room, { waiting }, socket);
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

  /**
   * The clock runs on a human's turn, unless the game is paused or no human is connected. One who
   * waits is enough: without the clock they would wait for a game that never ends.
   */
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
    const run = !room.pause && everySocket(room).length > 0;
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
  function connectionChanged(room: Room, place: Place): void {
    if (room.pause?.seat === place) {
      const awayEndsAt = room.sockets.has(place) ? null : now() + PAUSE_AWAY_MS;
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
    const before = room.state;
    Object.assign(room, replayProgress(events));
    room.nextSeq = events.length;
    room.stopTimers();
    // Their rejoin is answered with INVALID_TOKEN.
    for (const socket of reseat(room, before)) dropConnection(socket);
    if (events.at(-1)?.type === "GameAbandoned") {
      rooms.remove(room.code);
      for (const socket of everySocket(room)) dropConnection(socket);
      return;
    }
    syncTimers(room);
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
    const before = room.state;
    Object.assign(room, applyEvents(room, events, room.nextSeq));
    room.nextSeq = result.nextSeq;
    room.lastActivity = now();
    if (events.some((e) => e.type === "GameStarted")) room.pausesUsed.clear();
    // While a game is running nobody gets another seat number.
    const renumbered = events.some((e) => e.type === "GameStarted" || e.type === "PlayerLeft");
    if (renumbered && before.phase !== "playing") reseat(room, before);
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
    async function act(ack: Ack | undefined, decide: (room: Room, who: Place) => Decision) {
      if (data.code === undefined || data.place === undefined) return fail(ack, "NOT_IN_ROOM");
      const room = rooms.get(data.code);
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      await inRoom(room, ack, async () => {
        // Read only now: an earlier job may have given the seat to a bot or another number.
        const { place } = data;
        if (place === undefined) return fail(ack, "NOT_IN_ROOM");
        const decision = decide(room, place);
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
        put(room, 0, socket);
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
        // Joined twice at once: the first one may have been handled by now.
        if (data.code !== undefined) return fail(ack, "ALREADY_IN_ROOM");
        const { state } = room;
        const seatToken = randomBytes(32).toString("hex");
        const tokenHash = sha256(seatToken);
        const known = p.seatToken === undefined ? undefined : knownHash(state, p.seatToken);
        const decision = decideJoin(state, p.name, tokenHash, known);
        if (!decision.ok) return fail(ack, decision.code);
        if (!(await commit(room, decision.events))) return fail(ack, "CONFLICT");
        const place = placeOfHash(room.state, tokenHash);
        if (place === undefined) throw new Error("the new player has no place");
        await connectTo(room, place, socket);
        ack?.({ ok: true, ...(typeof place === "number" && { seat: place }), seatToken });
        await broadcast(room);
        const joined = decision.events.find((e) => e.type === "WaiterJoined");
        if (!joined) return;
        const news = { name: joined.payload.name, back: joined.payload.restores !== undefined };
        for (const other of room.sockets.values()) other.emit("player:joined", news);
      });
    });

    on("room:rejoin", async (p: z.infer<(typeof schemas)["room:rejoin"]>, ack) => {
      if (data.code !== undefined) return fail(ack, "ALREADY_IN_ROOM");
      const room = rooms.get(p.code.trim().toUpperCase());
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      await inRoom(room, ack, async () => {
        const place = matching(placesByHash(room.state), p.seatToken);
        if (place === undefined) return fail(ack, "INVALID_TOKEN");
        await connectTo(room, place, socket);
        ack?.({ ok: true, ...(typeof place === "number" && { seat: place }) });
        await broadcast(room);
      });
    });

    on("room:leave", async (_p, ack) => {
      if (data.code === undefined || data.place === undefined) return fail(ack, "NOT_IN_ROOM");
      const room = rooms.get(data.code);
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      await inRoom(room, ack, async () => {
        const { place } = data;
        if (place === undefined || socketAt(room, place) !== socket)
          return fail(ack, "NOT_IN_ROOM");
        const { phase, players } = room.state;
        const waiters = new Set(room.waiterSockets.keys());
        const connected = new Set(room.sockets.keys());
        const decision =
          typeof place === "number"
            ? decideLeave(room.state, place, connected, waiters)
            : decideStopWaiting(room.state, place.waiting, waiters);
        if (!decision.ok) return fail(ack, decision.code);

        if (!(await commit(room, decision.events))) return fail(ack, "CONFLICT");
        // Outside a game the others may have this number by now.
        if (socketAt(room, place) === socket) forget(room, place);
        data.code = undefined;
        data.place = undefined;
        await socket.leave(room.code);
        ack?.({ ok: true });

        if (humansIn(room.state) === 0) {
          rooms.remove(room.code);
          return;
        }
        const pauseEnds = room.pause?.seat === place || room.state.phase !== "playing";
        if (room.pause && pauseEnds) setPause(room, undefined);
        else syncTimers(room); // the clock stops if nobody is connected any more
        await broadcast(room);
        if (phase !== "playing" || typeof place !== "number") return;
        const news = { name: players[place]?.name };
        for (const other of room.sockets.values()) other.emit("player:left", news);
      });
    });

    on("room:pickBot", (p: z.infer<(typeof schemas)["room:pickBot"]>, ack) =>
      act(ack, (room, who) => decidePickBot(room.state, who, p.waiting, p.seat)),
    );

    on("room:addBot", (p: z.infer<(typeof schemas)["room:addBot"]>, ack) =>
      act(ack, (room, who) => decideAddBot(room.state, who, p.difficulty)),
    );

    on("room:setTimer", (p: z.infer<(typeof schemas)["room:setTimer"]>, ack) =>
      act(ack, (room, who) => decideSetTimer(room.state, who, p.seconds)),
    );

    on("room:setMatch", (p: z.infer<(typeof schemas)["room:setMatch"]>, ack) =>
      act(ack, (room, who) => decideSetMatch(room.state, who, p.target)),
    );

    /** Runs `job` in the queue of the socket's own room, for what is not in the event log. */
    async function inOwnRoom(ack: Ack | undefined, job: (room: Room, place: Place) => void) {
      if (data.code === undefined || data.place === undefined) return fail(ack, "NOT_IN_ROOM");
      const room = rooms.get(data.code);
      if (!room) return fail(ack, "ROOM_NOT_FOUND");
      await inRoom(room, ack, async () => {
        if (data.place === undefined) return fail(ack, "NOT_IN_ROOM");
        job(room, data.place);
      });
    }

    // For a phone that was asleep: what it received before may be out of date.
    on("room:sync", (_p, ack) =>
      inOwnRoom(ack, (room, place) => {
        sendState(room, place, socket);
        ack?.({ ok: true });
      }),
    );

    on("game:pause", (_p, ack) =>
      inOwnRoom(ack, (room, seat) => {
        const { phase, game } = room.state;
        if (phase !== "playing" || !game || typeof seat !== "number")
          return fail(ack, "GAME_NOT_PLAYING");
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

    on("game:again", (_p, ack) => act(ack, (room, who) => decideRestart(room.state, who, rand)));

    socket.on("disconnect", () => {
      const code = data.code;
      const room = code === undefined ? undefined : rooms.get(code);
      if (!room) return;
      track(
        room.run(async () => {
          // Only the seat's current socket counts; a replaced one must not mark it disconnected.
          const { place } = data;
          if (place === undefined || socketAt(room, place) !== socket) return;
          forget(room, place);
          connectionChanged(room, place);
          await broadcast(room);
        }),
        (err) => console.error("[disconnect]", err),
      );
    });

    /** Refuses a move that arrives after its turn, even if it is the same player's turn again. */
    function decideMove(
      room: Room,
      who: Place,
      turn: number | undefined,
      decide: (seat: number) => Decision,
    ): Decision {
      if (typeof who !== "number") return { ok: false, code: "GAME_NOT_PLAYING" };
      if (turn !== undefined && turn !== room.turn) return { ok: false, code: "TURN_OVER" };
      return room.pause ? { ok: false, code: "GAME_PAUSED" } : decide(who);
    }

    on("game:start", (_p, ack) => act(ack, (room, who) => decideStart(room.state, who, rand)));

    on("game:play", (p: z.infer<(typeof schemas)["game:play"]>, ack) =>
      act(ack, (room, who) =>
        decideMove(room, who, p.turn, (seat) => decidePlay(room.state, seat, p.cards as never)),
      ),
    );

    on("game:pass", (p: z.infer<(typeof schemas)["game:pass"]>, ack) =>
      act(ack, (room, who) =>
        decideMove(room, who, p?.turn, (seat) => decidePass(room.state, seat)),
      ),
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
