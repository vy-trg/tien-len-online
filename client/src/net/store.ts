import type { Card } from "@tien-len/rules";
import { readSession, readStorage, removeStorage, writeSession, writeStorage } from "../storage";
import type { Difficulty, MatchTarget, StateView, TurnSeconds, WaitingView } from "../protocol";

/** The part of a socket.io client the store uses, so tests can fake it. */
export interface NetSocket {
  connected: boolean;
  on(event: string, listener: (...args: never[]) => void): unknown;
  connect(): unknown;
  /** Closes the connection, or stops trying to get one. */
  disconnect(): unknown;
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
  /** Whether the socket should be open. On Home and the offline pages it is not. */
  wanted: boolean;
  /** The server is up but does not serve rooms yet (a restart or a handover). */
  starting: boolean;
  /** The server closed this socket because the seat was opened elsewhere; wait for the player. */
  kicked: boolean;
  view: StateView | null;
  /** Instead of `view` while the player waits for the next game. */
  waiting: WaitingView | null;
  /**
   * When `view` arrived: its remaining times count from here. Null while it may be out of date,
   * because the tab was hidden and no fresh state has come since.
   */
  clockFrom: number | null;
  /**
   * Which connection `view` or `waiting` came through. The first view of each is only a new start: what
   * happened before it was missed.
   */
  connection: number;
  /** My play or pass for the turn in `view` was sent, and not refused. */
  moved: boolean;
  /** The newest automatic play, for a moment. */
  auto: { seat: number; cards: Card[] | null } | null;
  /** The newest player who left during the game, for a moment. */
  left: { name: string } | null;
  /** The newest person who joined during or after a game, for a moment. */
  joined: { name: string; back: boolean } | null;
  session: Session | null;
  /** The reason the last action failed, until the next action. */
  error: string | null;
  notice: "SESSION_EXPIRED" | null;
  /** True for a moment after a lost connection is back and the seat was rejoined. */
  reconnected: boolean;
}

const SESSION_KEY = "tienlen.session";
/**
 * The seats this browser gave up, newest first. Joining the same room with the token brings the
 * points back. Apart from the session, so that nothing rejoins by itself.
 */
const FORMER_KEY = "tienlen.formerSeats";
const MAX_FORMER = 5;
/** Set while this tab shows a running game, so a page reload can be told from a fresh visit. */
const IN_GAME_KEY = "tienlen.inGame";
const RECONNECTED_MS = 3000;
const NEWS_MS = 5000;
const ACK_TIMEOUT_MS = 5000;
const RETRY_MS = 2000;
/** How long Create and Join wait for the server. A sleeping free host needs about a minute. */
const CONNECT_LIMIT_MS = 2 * 60_000;
/** A tab hidden this long lets go of its socket, whose heartbeats would keep the host awake. */
const HIDDEN_LIMIT_MS = 10 * 60_000;
const REJOIN_TRIES = 3;

function load(key: string): unknown {
  try {
    return JSON.parse(readStorage(key) ?? "null");
  } catch {
    return null; // a corrupt value is the same as none
  }
}

function toSession(value: unknown): Session | null {
  const s = value as Partial<Session> | null;
  return typeof s?.code === "string" && typeof s.seatToken === "string"
    ? { code: s.code, seatToken: s.seatToken }
    : null;
}

const loadSession = () => toSession(load(SESSION_KEY));

function formerSeats(): Session[] {
  const saved = load(FORMER_KEY);
  return Array.isArray(saved) ? saved.flatMap((s) => toSession(s) ?? []) : [];
}

function rememberSeat(seat: Session) {
  const others = formerSeats().filter((s) => s.code !== seat.code);
  writeStorage(FORMER_KEY, JSON.stringify([seat, ...others].slice(0, MAX_FORMER)));
}

export function createStore(socket: NetSocket) {
  let state: ClientState = {
    connected: socket.connected,
    wanted: false,
    starting: false,
    kicked: false,
    view: null,
    waiting: null,
    clockFrom: null,
    connection: 0,
    moved: false,
    auto: null,
    left: null,
    joined: null,
    session: loadSession(),
    error: null,
    notice: null,
    reconnected: false,
  };
  let connectionLost = readSession(IN_GAME_KEY) === "1";
  let reconnectedTimer: ReturnType<typeof setTimeout> | undefined;
  let rejoinTimer: ReturnType<typeof setTimeout> | undefined;
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
  let newsTimer: ReturnType<typeof setTimeout> | undefined;
  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  /** The tab was hidden, and the server has not answered a sync since. */
  let outOfDate = false;
  let syncId = 0;
  let viewAt = 0;
  let connections = 0;
  /** The socket was closed because the tab was hidden; open it when the tab is back. */
  let asleep = false;
  /** Number of the newest rejoin and of the newest create or join; older ones are ignored. */
  let rejoinId = 0;
  let entryId = 0;
  let sending = false;
  /** The turn of the move that was sent last, unless it failed. */
  let movedIn: string | null = null;
  const waiters: ((connected: boolean) => void)[] = [];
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

  function open() {
    set({ wanted: true, kicked: false });
    if (!socket.connected) socket.connect();
  }

  function close() {
    clearTimeout(rejoinTimer);
    rejoinId++;
    socket.disconnect();
    set({ wanted: false, starting: false, connected: false });
  }

  /** Resolves true once connected, or false after `ms`. */
  function connection(ms: number): Promise<boolean> {
    if (socket.connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), ms);
      waiters.push((connected) => {
        clearTimeout(timer);
        resolve(connected);
      });
    });
  }

  function saveSession(session: Session) {
    writeStorage(SESSION_KEY, JSON.stringify(session));
    set({ session });
  }

  function dropSession(patch: Partial<ClientState> = {}) {
    // Another tab may have joined again since, with a token of its own.
    if (loadSession()?.seatToken === state.session?.seatToken) removeStorage(SESSION_KEY);
    writeSession(IN_GAME_KEY, "");
    connectionLost = false;
    set({ session: null, view: null, waiting: null, ...patch });
    close();
  }

  /** The turn on the screen, so that a late move cannot count for another one. */
  function seenTurn(): { turn: number } | undefined {
    const turn = state.view?.turn;
    // Missing while a server from before the turn number is still running; it would refuse the field.
    return typeof turn === "number" ? { turn } : undefined;
  }

  /** Runs one player action: clears the old error first, shows the new one if it fails. */
  async function act(event: string, payload?: unknown): Promise<Ack> {
    set({ error: null, notice: null });
    const ack = await request(event, payload);
    // The server is handing over: it drops this connection next, and the rejoin does the rest.
    if (ack.code === "SERVER_STARTING") set({ starting: true });
    else if (!ack.ok) set({ error: ack.code ?? "UNKNOWN" });
    return ack;
  }

  /**
   * A play or pass, at most one per turn. The answer arrives before the new state, so a second tap
   * can still see the old turn after the first one was accepted.
   */
  async function move(event: string, payload?: object): Promise<Ack> {
    const turn = seenTurn();
    const id = `${state.view?.gameId}/${turn?.turn}`;
    if (movedIn === id) return { ok: false };
    movedIn = id;
    set({ moved: true });
    const ack = await act(event, payload || turn ? { ...payload, ...turn } : undefined);
    if (movedIn === id && (!ack.ok || !turn)) {
      movedIn = null;
      set({ moved: false });
    }
    return ack;
  }

  /**
   * Create or join: opens the socket and waits until the server is ready. On failure the socket is
   * closed again. Trying again after SERVER_STARTING is safe: the server did nothing.
   */
  async function enter(event: string, payload: unknown): Promise<Ack> {
    const cancelled: Ack = { ok: false };
    if (sending) return cancelled;
    const id = ++entryId;
    const failed = (ack: Ack) => {
      close();
      set({ error: ack.code ?? "UNKNOWN" });
      return ack;
    };
    set({ error: null, notice: null });
    const giveUpAt = Date.now() + CONNECT_LIMIT_MS;
    for (;;) {
      open();
      const connected = await connection(giveUpAt - Date.now());
      if (id !== entryId) return cancelled;
      if (!connected) return failed({ ok: false, code: "NETWORK" });

      sending = true;
      const ack = await request(event, payload);
      sending = false;
      if (ack.ok) {
        set({ starting: false });
        return ack;
      }
      if (id !== entryId) {
        close();
        return cancelled;
      }
      if (ack.code !== "SERVER_STARTING" || Date.now() >= giveUpAt) return failed(ack);
      set({ starting: true });
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      if (id !== entryId) return cancelled;
    }
  }

  function showReconnected() {
    connectionLost = false;
    set({ reconnected: true });
    clearTimeout(reconnectedTimer);
    reconnectedTimer = setTimeout(() => set({ reconnected: false }), RECONNECTED_MS);
  }

  /**
   * A phone can freeze a hidden page and deliver old states when it wakes up, so only a state sent
   * after the tab is visible again may start the countdown. It arrives just before the answer.
   */
  function sync() {
    clearTimeout(syncTimer);
    const id = ++syncId;
    if (document.visibilityState === "hidden") return;
    if (!state.session) outOfDate = false;
    if (!outOfDate || !state.connected) return; // after a lost connection the rejoin calls this
    void request("room:sync", undefined).then((ack) => {
      if (id !== syncId) return;
      if (!ack.ok) {
        syncTimer = setTimeout(sync, RETRY_MS);
        return;
      }
      outOfDate = false;
      set({ clockFrom: viewAt });
    });
  }

  function rejoin(attempt = 1) {
    const session = state.session;
    if (!session) return;
    clearTimeout(rejoinTimer);
    const id = ++rejoinId;
    void request("room:rejoin", session).then((ack) => {
      if (id !== rejoinId) return;
      // Not a verdict on the seat, so keep the token and ask until the server is ready.
      if (ack.code === "SERVER_STARTING") {
        set({ starting: true });
        rejoinTimer = setTimeout(() => state.connected && rejoin(), RETRY_MS);
        return;
      }
      set({ starting: false });
      if (ack.ok) {
        if (connectionLost) showReconnected();
        sync();
        return;
      }
      // The answer to our own leaving may have been lost, so the seat may still be worth something.
      if (ack.code === "INVALID_TOKEN" && loadSession()?.seatToken === session.seatToken) {
        rememberSeat(session);
      }
      if (ack.code === "INVALID_TOKEN" || ack.code === "ROOM_NOT_FOUND") {
        return dropSession({ notice: "SESSION_EXPIRED" });
      }
      if (ack.code === "NETWORK" && attempt < REJOIN_TRIES) {
        rejoinTimer = setTimeout(
          () => state.connected && !state.view && !state.waiting && rejoin(attempt + 1),
          RETRY_MS,
        );
      } else {
        set({ error: ack.code ?? "UNKNOWN" });
      }
    });
  }

  function onVisibilityChange() {
    clearTimeout(hiddenTimer);
    if (document.visibilityState === "hidden") {
      outOfDate = true;
      syncId++;
      clearTimeout(syncTimer);
      set({ clockFrom: null });
      hiddenTimer = setTimeout(() => {
        if (!state.session || !state.wanted) return;
        asleep = true;
        close();
      }, HIDDEN_LIMIT_MS);
      return;
    }
    sync();
    if (asleep) {
      asleep = false;
      if (state.session) open();
    }
  }

  socket.on("connect", () => {
    connections++;
    set({ connected: true, kicked: false });
    for (const resolve of waiters.splice(0)) resolve(true);
    rejoin();
  });
  socket.on("disconnect", (reason: string) => {
    if (state.view || state.waiting) connectionLost = true;
    // After "io server disconnect" socket.io does not retry by itself, and we must not either:
    // two tabs holding the same seat would kick each other forever.
    const kicked = reason === "io server disconnect";
    set({ connected: false, kicked, wanted: state.wanted && !kicked });
  });
  // Nobody played for too long. The room is gone, so there is nothing to reconnect to.
  socket.on("room:closed", () => dropSession({ notice: "SESSION_EXPIRED" }));
  socket.on("state", (view: StateView) => {
    writeSession(IN_GAME_KEY, view.phase === "playing" ? "1" : "");
    const samePhase = state.view?.phase === view.phase;
    viewAt = Date.now();
    const resumed = state.error === "GAME_PAUSED" && !view.pause;
    set({
      view,
      waiting: null,
      clockFrom: outOfDate ? null : viewAt,
      connection: connections,
      moved: movedIn !== null && movedIn === `${view.gameId}/${view.turn}`,
      error: samePhase && !resumed ? state.error : null,
    });
  });
  socket.on("waiting", (waiting: WaitingView) => {
    writeSession(IN_GAME_KEY, "");
    const samePhase = state.waiting?.phase === waiting.phase;
    set({
      waiting,
      view: null,
      connection: connections,
      error: samePhase ? state.error : null,
    });
  });
  function showNews(news: Partial<Pick<ClientState, "auto" | "left" | "joined">>) {
    const none = { auto: null, left: null, joined: null };
    set({ ...none, ...news });
    clearTimeout(newsTimer);
    newsTimer = setTimeout(() => set(none), NEWS_MS);
  }
  socket.on("turn:auto", (auto: NonNullable<ClientState["auto"]>) => showNews({ auto }));
  socket.on("player:left", (left: NonNullable<ClientState["left"]>) => showNews({ left }));
  socket.on("player:joined", (joined: NonNullable<ClientState["joined"]>) => showNews({ joined }));

  document.addEventListener("visibilitychange", onVisibilityChange);
  onVisibilityChange(); // the page may have been opened in a background tab
  if (state.session) open();

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async create(name: string) {
      const ack = await enter("room:create", { name });
      if (ack.ok) saveSession({ code: String(ack.code), seatToken: String(ack.seatToken) });
      return ack.ok;
    },
    async join(code: string, name: string) {
      const normalized = code.trim().toUpperCase();
      const seatToken = formerSeats().find((s) => s.code === normalized)?.seatToken;
      const ack = await enter("room:join", { code: normalized, name, seatToken });
      if (ack.ok) saveSession({ code: normalized, seatToken: String(ack.seatToken) });
      return ack.ok;
    },
    async leave() {
      const { session } = state;
      const ack = await act("room:leave");
      if (ack.ok) {
        if (session) rememberSeat(session);
        dropSession();
      }
      return ack.ok;
    },
    start: () => act("game:start"),
    addBot: (difficulty: Difficulty) => act("room:addBot", { difficulty }),
    pickBot: (waiting: number, seat: number) => act("room:pickBot", { waiting, seat }),
    again: () => act("game:again"),
    setTimer: (seconds: TurnSeconds | null) => act("room:setTimer", { seconds }),
    setMatch: (target: MatchTarget | null) => act("room:setMatch", { target }),
    pause: () => act("game:pause"),
    resume: () => act("game:resume"),
    pass: () => move("game:pass"),
    play: (cards: readonly Card[]) =>
      move("game:play", { cards: cards.map(({ rank, suit }) => ({ rank, suit })) }),

    reconnect: open,
    /** Gives up a create or join that is still waiting for the server, and forgets its error. */
    cancelEntry() {
      if (state.session) return;
      entryId++;
      if (state.wanted && !sending) close();
      if (state.error) set({ error: null });
    },
    dismissNotice: () => set({ notice: null }),
  };
}

export type Store = ReturnType<typeof createStore>;
