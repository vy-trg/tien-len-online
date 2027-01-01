import type { Socket } from "socket.io";
import type { RoomState } from "./game/events";

type Timer = ReturnType<typeof setTimeout>;

/**
 * The time of the current human turn. Never changed in place: starting and stopping it make a new
 * object, so a timeout already waiting in the room queue can tell that it is out of date.
 */
export interface TurnClock {
  /** The room's `turn` when it was made. */
  readonly turn: number;
  readonly totalMs: number;
  /** Time left when it was started or stopped. */
  readonly leftMs: number;
  /** Null while stopped. */
  readonly startedAt: number | null;
}

/** Replaced, not changed, for the same reason as TurnClock. */
export interface Pause {
  readonly seat: number;
  /** When it ends by itself: after 5 minutes, or sooner while the player who paused is away. */
  readonly endsAt: number;
  readonly awayEndsAt: number | null;
}

export interface Room {
  readonly gameId: string;
  readonly code: string;
  state: RoomState;
  /** Next free seq in this game's event log. */
  nextSeq: number;
  /** Identifies the current turn: nextSeq when it began. */
  turn: number;
  lastActivity: number;
  /** Live connection per human seat. A human seat missing here is shown as disconnected. */
  readonly sockets: Map<number, Socket>;
  /** Live connection per person who waits for the next game, by their id. */
  readonly waiterSockets: Map<number, Socket>;
  /** Pending bot move, if it is a bot's turn. */
  botTimer: Timer | undefined;
  clock: TurnClock | undefined;
  clockTimer: Timer | undefined;
  /** Only in memory: a restart ends it. */
  pause: Pause | undefined;
  pauseTimer: Timer | undefined;
  /** Pauses used in the current game, by seat. */
  readonly pausesUsed: Map<number, number>;
  /** Cancels everything that would happen by itself, and forgets the clock and the pause. */
  stopTimers(): void;
  /** Resolves once every job queued so far has finished. */
  idle(): Promise<void>;
  /** Runs `fn` after every earlier job of this room has finished, so actions never interleave. */
  run<T>(fn: () => Promise<T>): Promise<T>;
}

export const IDLE_MS = 30 * 60 * 1000;

export function createRoom(init: {
  gameId: string;
  code: string;
  state: RoomState;
  nextSeq: number;
  /** Not needed for a room without a game. */
  turn?: number;
  now: number;
}): Room {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    gameId: init.gameId,
    code: init.code,
    state: init.state,
    nextSeq: init.nextSeq,
    turn: init.turn ?? 0,
    lastActivity: init.now,
    sockets: new Map(),
    waiterSockets: new Map(),
    botTimer: undefined,
    clock: undefined,
    clockTimer: undefined,
    pause: undefined,
    pauseTimer: undefined,
    pausesUsed: new Map(),
    stopTimers() {
      for (const timer of [this.botTimer, this.clockTimer, this.pauseTimer]) clearTimeout(timer);
      this.botTimer = this.clockTimer = this.pauseTimer = undefined;
      this.clock = this.pause = undefined;
    },
    idle: () => tail.then(() => undefined),
    run(fn) {
      const result = tail.then(fn, fn);
      tail = result.catch(() => undefined);
      return result;
    },
  };
}

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  /** Codes handed out for rooms still being created, so two creates can't pick the same one. */
  private readonly reserved = new Set<string>();

  has(code: string): boolean {
    return this.rooms.has(code) || this.reserved.has(code);
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  reserve(code: string): void {
    this.reserved.add(code);
  }

  release(code: string): void {
    this.reserved.delete(code);
  }

  add(room: Room): void {
    this.reserved.delete(room.code);
    this.rooms.set(room.code, room);
  }

  remove(code: string): void {
    this.rooms.get(code)?.stopTimers();
    this.rooms.delete(code);
  }

  clear(): void {
    for (const room of this.rooms.values()) room.stopTimers();
    this.rooms.clear();
    this.reserved.clear();
  }

  all(): Room[] {
    return [...this.rooms.values()];
  }

  get size(): number {
    return this.rooms.size;
  }

  /** Removes rooms idle for at least `idleMs`; returns their codes. */
  sweep(now: number, idleMs: number = IDLE_MS): string[] {
    const removed: string[] = [];
    for (const [code, room] of this.rooms) {
      if (now - room.lastActivity >= idleMs) {
        this.remove(code);
        removed.push(code);
      }
    }
    return removed;
  }
}
