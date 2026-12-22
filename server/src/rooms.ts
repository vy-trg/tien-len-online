import type { Socket } from "socket.io";
import type { RoomState } from "./game/events";

export interface Room {
  readonly gameId: string;
  readonly code: string;
  state: RoomState;
  /** Next free seq in this game's event log. */
  nextSeq: number;
  lastActivity: number;
  /** Live connection per human seat. A human seat missing here is shown as disconnected. */
  readonly sockets: Map<number, Socket>;
  /** Pending easy-bot move, if it is a bot's turn. */
  botTimer: ReturnType<typeof setTimeout> | undefined;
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
  now: number;
}): Room {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    gameId: init.gameId,
    code: init.code,
    state: init.state,
    nextSeq: init.nextSeq,
    lastActivity: init.now,
    sockets: new Map(),
    botTimer: undefined,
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
    this.rooms.delete(code);
  }

  clear(): void {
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
        this.rooms.delete(code);
        removed.push(code);
      }
    }
    return removed;
  }
}
