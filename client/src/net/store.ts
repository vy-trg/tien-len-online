import type { Card } from "@tien-len/rules";
import { readSession, readStorage, removeStorage, writeSession, writeStorage } from "../storage";
import type { Difficulty, StateView } from "../protocol";

/** The part of a socket.io client the store uses, so tests can fake it. */
export interface NetSocket {
  connected: boolean;
  on(event: string, listener: (...args: never[]) => void): unknown;
  connect(): unknown;
  timeout(ms: number): {
    emit(
      event: string,
      payload: unknown,
      callback: (err: Error | null, response?: Ack) => void,
    ): unknown;
  };
}

interface Ack {
  ok: boolean;
  code?: string;
  [key: string]: unknown;
}

export interface Session {
  code: string;
  seatToken: string;
}

export interface ClientState {
  connected: boolean;
  /** The server closed this socket because the seat was opened elsewhere; wait for the player. */
  kicked: boolean;
  view: StateView | null;
  session: Session | null;
  /** The reason the last action failed, until the next action. */
  error: string | null;
  notice: "SESSION_EXPIRED" | null;
  /** True for a moment after a lost connection is back and the seat was rejoined. */
  reconnected: boolean;
}

const SESSION_KEY = "tienlen.session";
/** Set while this tab shows a running game, so a page reload can be told from a fresh visit. */
const IN_GAME_KEY = "tienlen.inGame";
const RECONNECTED_MS = 3000;
const ACK_TIMEOUT_MS = 5000;
const REJOIN_RETRY_MS = 2000;
const REJOIN_TRIES = 3;

function loadSession(): Session | null {
  const raw = readStorage(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const s = parsed as Partial<Session> | null;
    if (typeof s?.code === "string" && typeof s.seatToken === "string") {
      return { code: s.code, seatToken: s.seatToken };
    }
  } catch {
    // fall through: a corrupt value is the same as none
  }
  return null;
}

export function createStore(socket: NetSocket) {
  let state: ClientState = {
    connected: socket.connected,
    kicked: false,
    view: null,
    session: loadSession(),
    error: null,
    notice: null,
    reconnected: false,
  };
  let connectionLost = readSession(IN_GAME_KEY) === "1";
  let reconnectedTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function set(patch: Partial<ClientState>) {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  function request(event: string, payload: unknown): Promise<Ack> {
    return new Promise((resolve) => {
      socket.timeout(ACK_TIMEOUT_MS).emit(event, payload, (err, response) => {
        resolve(
          err ? { ok: false, code: "NETWORK" } : (response ?? { ok: false, code: "UNKNOWN" }),
        );
      });
    });
  }

  function saveSession(session: Session) {
    writeStorage(SESSION_KEY, JSON.stringify(session));
    set({ session });
  }

  function dropSession(patch: Partial<ClientState> = {}) {
    removeStorage(SESSION_KEY);
    writeSession(IN_GAME_KEY, "");
    connectionLost = false;
    set({ session: null, view: null, ...patch });
  }

  /** Runs one player action: clears the old error first, shows the new one if it fails. */
  async function act(event: string, payload?: unknown): Promise<Ack> {
    set({ error: null, notice: null });
    const ack = await request(event, payload);
    if (!ack.ok) set({ error: ack.code ?? "UNKNOWN" });
    return ack;
  }

  function showReconnected() {
    connectionLost = false;
    set({ reconnected: true });
    clearTimeout(reconnectedTimer);
    reconnectedTimer = setTimeout(() => set({ reconnected: false }), RECONNECTED_MS);
  }

  function rejoin(attempt = 1) {
    const session = state.session;
    if (!session) return;
    void request("room:rejoin", session).then((ack) => {
      if (ack.ok) {
        if (connectionLost) showReconnected();
        return;
      }
      if (ack.code === "INVALID_TOKEN" || ack.code === "ROOM_NOT_FOUND") {
        return dropSession({ notice: "SESSION_EXPIRED" });
      }
      if (ack.code === "NETWORK" && attempt < REJOIN_TRIES) {
        setTimeout(
          () => state.connected && state.view === null && rejoin(attempt + 1),
          REJOIN_RETRY_MS,
        );
      } else {
        set({ error: ack.code ?? "UNKNOWN" });
      }
    });
  }

  socket.on("connect", () => {
    set({ connected: true, kicked: false });
    rejoin();
  });
  socket.on("disconnect", (reason: string) => {
    if (state.view) connectionLost = true;
    // After "io server disconnect" socket.io does not retry by itself, and we must not either:
    // two tabs holding the same seat would kick each other forever.
    set({ connected: false, kicked: reason === "io server disconnect" });
  });
  socket.on("state", (view: StateView) => {
    writeSession(IN_GAME_KEY, view.phase === "playing" ? "1" : "");
    const samePhase = state.view?.phase === view.phase;
    set({ view, error: samePhase ? state.error : null });
  });

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async create(name: string) {
      const ack = await act("room:create", { name });
      if (ack.ok) saveSession({ code: String(ack.code), seatToken: String(ack.seatToken) });
      return ack.ok;
    },
    async join(code: string, name: string) {
      const normalized = code.trim().toUpperCase();
      const ack = await act("room:join", { code: normalized, name });
      if (ack.ok) saveSession({ code: normalized, seatToken: String(ack.seatToken) });
      return ack.ok;
    },
    async leave() {
      const ack = await act("room:leave");
      if (ack.ok) dropSession();
      return ack.ok;
    },
    start: () => act("game:start"),
    addBot: (difficulty: Difficulty) => act("room:addBot", { difficulty }),
    again: () => act("game:again"),
    pass: () => act("game:pass"),
    play: (cards: readonly Card[]) =>
      act("game:play", { cards: cards.map(({ rank, suit }) => ({ rank, suit })) }),

    reconnect() {
      set({ kicked: false });
      socket.connect();
    },
    dismissNotice: () => set({ notice: null }),
  };
}

export type Store = ReturnType<typeof createStore>;
