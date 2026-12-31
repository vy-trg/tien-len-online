import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StateView } from "../protocol";
import { FakeSocket } from "../testing/fakeSocket";
import { waitingViewOf } from "../testing/view";
import { createStore } from "./store";

const view = (over: Partial<StateView> = {}): StateView => ({
  phase: "lobby",
  gameId: "room:1",
  myStats: null,
  turnSeconds: null,
  clock: null,
  pause: null,
  myAuto: null,
  waiting: [],
  match: null,
  turn: null,
  seat: 0,
  host: 0,
  players: [],
  hand: [],
  table: null,
  round: [],
  whoseTurn: null,
  passed: [],
  disconnected: [],
  finishOrder: [],
  requiredCard: null,
  ...over,
});

const SESSION = { code: "ABCDE", seatToken: "tok" };
let socket: FakeSocket;
beforeEach(() => {
  socket = new FakeSocket();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe("create and join", () => {
  it("create saves {code, seatToken} after the server accepts", async () => {
    socket.answers["room:create"] = { ok: true, code: "ABCDE", seat: 0, seatToken: "tok" };
    const store = createStore(socket);
    socket.connectNow();
    await store.create("An");
    expect(socket.eventsOf("room:create")[0]?.payload).toEqual({ name: "An" });
    expect(store.getState().session).toEqual(SESSION);
    expect(JSON.parse(localStorage.getItem("tienlen.session") as string)).toEqual(SESSION);
  });

  it("join sends the code trimmed and upper-cased", async () => {
    socket.answers["room:join"] = { ok: true, seat: 1, seatToken: "t2" };
    const store = createStore(socket);
    socket.connectNow();
    await store.join(" abcde ", "Bo");
    expect(socket.eventsOf("room:join")[0]?.payload).toEqual({ code: "ABCDE", name: "Bo" });
    expect(store.getState().session).toEqual({ code: "ABCDE", seatToken: "t2" });
  });

  it("a rejected join keeps the error until the next action", async () => {
    socket.answers["room:join"] = { ok: false, code: "ROOM_NOT_FOUND" };
    const store = createStore(socket);
    socket.connectNow();
    await store.join("ZZZZZ", "Bo");
    expect(store.getState().error).toBe("ROOM_NOT_FOUND");
    expect(store.getState().session).toBeNull();
    socket.answers["room:join"] = { ok: true, seat: 1, seatToken: "t" };
    const joined = store.join("ABCDE", "Bo");
    socket.connectNow(); // the failed join closed the socket
    await joined;
    expect(store.getState().error).toBeNull();
  });

  it("an answer that never comes becomes a NETWORK error", async () => {
    socket.answers["game:pass"] = "timeout";
    const store = createStore(socket);
    socket.connectNow();
    await store.pass();
    expect(store.getState().error).toBe("NETWORK");
  });
});

describe("state and errors", () => {
  it("keeps the latest state from the server", () => {
    const store = createStore(socket);
    socket.fire("state", view({ seat: 2 }));
    expect(store.getState().view?.seat).toBe(2);
  });

  it("a rejected move stays visible while the view updates, and clears when the phase changes", async () => {
    socket.answers["game:play"] = { ok: false, code: "DOES_NOT_BEAT" };
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", view({ phase: "playing" }));
    await store.play([{ rank: 5, suit: 0 }]);
    expect(store.getState().error).toBe("DOES_NOT_BEAT");
    socket.fire("state", view({ phase: "playing", whoseTurn: 1 }));
    expect(store.getState().error).toBe("DOES_NOT_BEAT");
    socket.fire("state", view({ phase: "finished" }));
    expect(store.getState().error).toBeNull();
  });

  it("sends only rank and suit when playing", async () => {
    const store = createStore(socket);
    socket.connectNow();
    await store.play([{ rank: 5, suit: 0, extra: 1 } as never]);
    expect(socket.eventsOf("game:play")[0]?.payload).toEqual({ cards: [{ rank: 5, suit: 0 }] });
  });

  it("addBot sends the chosen level", async () => {
    const store = createStore(socket);
    socket.connectNow();
    await store.addBot("hard");
    expect(socket.eventsOf("room:addBot")[0]?.payload).toEqual({ difficulty: "hard" });
  });

  it.each([
    ["start", "game:start"],
    ["again", "game:again"],
    ["pass", "game:pass"],
  ] as const)("%s emits %s", async (method, event) => {
    const store = createStore(socket);
    socket.connectNow();
    await store[method]();
    expect(socket.eventsOf(event)).toHaveLength(1);
  });
});

describe("reconnect", () => {
  it("loads a saved session and rejoins on connect, also after a drop", () => {
    localStorage.setItem("tienlen.session", JSON.stringify(SESSION));
    const store = createStore(socket);
    expect(store.getState().session).toEqual(SESSION);

    socket.connectNow();
    expect(socket.eventsOf("room:rejoin")[0]?.payload).toEqual(SESSION);
    expect(store.getState().connected).toBe(true);

    socket.dropNow();
    expect(store.getState().connected).toBe(false);
    expect(store.getState().session).toEqual(SESSION);

    socket.connectNow();
    expect(socket.eventsOf("room:rejoin")).toHaveLength(2);
    expect(store.getState().connected).toBe(true);
  });

  it("does not rejoin when there is no saved session", () => {
    createStore(socket);
    socket.connectNow();
    expect(socket.eventsOf("room:rejoin")).toHaveLength(0);
  });

  it.each(["INVALID_TOKEN", "ROOM_NOT_FOUND"])(
    "forgets the session and says so when the server answers %s",
    async (code) => {
      localStorage.setItem("tienlen.session", JSON.stringify(SESSION));
      socket.answers["room:rejoin"] = { ok: false, code };
      const store = createStore(socket);
      socket.fire("state", view());
      socket.connectNow();
      await Promise.resolve();
      expect(store.getState().session).toBeNull();
      expect(store.getState().view).toBeNull();
      expect(store.getState().notice).toBe("SESSION_EXPIRED");
      expect(localStorage.getItem("tienlen.session")).toBeNull();
    },
  );

  it("keeps the session on other failures", async () => {
    localStorage.setItem("tienlen.session", JSON.stringify(SESSION));
    socket.answers["room:rejoin"] = { ok: false, code: "RATE_LIMITED" };
    const store = createStore(socket);
    socket.connectNow();
    await Promise.resolve();
    expect(store.getState().session).toEqual(SESSION);
  });

  it("retries the rejoin if the server does not answer", async () => {
    vi.useFakeTimers();
    localStorage.setItem("tienlen.session", JSON.stringify(SESSION));
    socket.answers["room:rejoin"] = "timeout";
    createStore(socket);
    socket.connectNow();
    expect(socket.eventsOf("room:rejoin")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(socket.eventsOf("room:rejoin")).toHaveLength(2);
  });

  it("ignores a corrupt saved session", () => {
    localStorage.setItem("tienlen.session", "{not json");
    expect(createStore(socket).getState().session).toBeNull();
    localStorage.setItem("tienlen.session", JSON.stringify({ code: 5 }));
    expect(createStore(socket).getState().session).toBeNull();
  });

  it("when the server closes this socket (seat opened elsewhere) it waits for the player instead of fighting", () => {
    const store = createStore(socket);
    socket.connectNow();
    socket.dropNow("io server disconnect");
    expect(store.getState().kicked).toBe(true);
    expect(socket.connectCalls).toBe(0);
    store.reconnect();
    expect(socket.connectCalls).toBe(1);
    expect(store.getState().kicked).toBe(false);
  });
});

describe("reconnected notice", () => {
  const flush = () => vi.advanceTimersByTimeAsync(0);
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    localStorage.setItem("tienlen.session", JSON.stringify(SESSION));
  });

  it("is not shown on the first load of a fresh visit", async () => {
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    expect(store.getState().reconnected).toBe(false);
  });

  it("is shown for a short time after a dropped connection is back", async () => {
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    socket.fire("state", view());
    socket.dropNow();
    expect(store.getState().reconnected).toBe(false);
    socket.connectNow();
    await flush();
    expect(store.getState().reconnected).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(store.getState().reconnected).toBe(false);
  });

  it.each([
    ["playing", true],
    ["lobby", false],
    ["finished", false],
  ] as const)("after a page reload in phase %s: %s", async (phase, shown) => {
    createStore(socket);
    socket.connectNow();
    socket.fire("state", view({ phase }));

    const reloaded = new FakeSocket();
    const store = createStore(reloaded);
    reloaded.connectNow();
    await flush();
    expect(store.getState().reconnected).toBe(shown);
  });

  it("is not shown when the rejoin fails", async () => {
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    socket.fire("state", view({ phase: "playing" }));
    socket.answers["room:rejoin"] = { ok: false, code: "ROOM_NOT_FOUND" };
    socket.dropNow();
    socket.connectNow();
    await flush();
    expect(store.getState().reconnected).toBe(false);
    expect(store.getState().session).toBeNull();
  });
});

describe("leave", () => {
  it("clears the session and the view once the server agrees", async () => {
    localStorage.setItem("tienlen.session", JSON.stringify(SESSION));
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", view());
    await store.leave();
    expect(store.getState().session).toBeNull();
    expect(store.getState().view).toBeNull();
    expect(localStorage.getItem("tienlen.session")).toBeNull();
  });

  it("keeps everything and shows the reason when the server refuses", async () => {
    localStorage.setItem("tienlen.session", JSON.stringify(SESSION));
    socket.answers["room:leave"] = { ok: false, code: "DB_ERROR" };
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", view({ phase: "playing" }));
    await store.leave();
    expect(store.getState().session).toEqual(SESSION);
    expect(store.getState().view).not.toBeNull();
    expect(store.getState().error).toBe("DB_ERROR");
  });
});

describe("a quick double tap", () => {
  const playing = (turn: number) => view({ phase: "playing", whoseTurn: 0, turn });
  const three = [{ rank: 3, suit: 0 }] as const;

  it("sends one move, also when the second tap comes after the answer but before the state", async () => {
    socket.answers["game:play"] = "later";
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", playing(12));
    const first = store.play(three);
    expect((await store.play(three)).ok).toBe(false);
    expect((await store.pass()).ok).toBe(false);
    socket.later[0]!();
    expect((await first).ok).toBe(true);
    expect((await store.play(three)).ok).toBe(false);
    expect(socket.eventsOf("game:play")).toHaveLength(1);
    expect(socket.eventsOf("game:pass")).toHaveLength(0);
    expect(store.getState().error).toBeNull();

    socket.fire("state", playing(14));
    await store.pass();
    expect(socket.eventsOf("game:pass")).toHaveLength(1);
  });

  it("can be tried again after the server refused the move or did not answer", async () => {
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", playing(12));
    for (const answer of [{ ok: false, code: "DB_ERROR" }, "timeout", { ok: true }] as const) {
      socket.answers["game:pass"] = answer;
      await store.pass();
    }
    expect(socket.eventsOf("game:pass")).toHaveLength(3);
  });

  it("does not block a room whose server sends no turn number", async () => {
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", { ...playing(1), turn: undefined });
    await store.pass();
    await store.pass();
    expect(socket.eventsOf("game:pass")).toHaveLength(2);
  });
});

const saveSession = () => localStorage.setItem("tienlen.session", JSON.stringify(SESSION));
const savedSession = () => JSON.parse(localStorage.getItem("tienlen.session") ?? "null") as unknown;
const flush = () => vi.advanceTimersByTimeAsync(0);
const MINUTE = 60_000;

describe("SERVER_STARTING", () => {
  beforeEach(() => vi.useFakeTimers());

  it("keeps the seat token and retries the rejoin for as long as it takes, even mid-game", async () => {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    socket.fire("state", view({ phase: "playing" }));
    socket.answers["room:rejoin"] = { ok: false, code: "SERVER_STARTING" };
    socket.dropNow();
    socket.connectNow();
    await vi.advanceTimersByTimeAsync(3 * MINUTE);

    expect(savedSession()).toEqual(SESSION);
    expect(store.getState()).toMatchObject({ session: SESSION, starting: true, error: null });
    expect(store.getState().view).not.toBeNull();
    expect(socket.eventsOf("room:rejoin").length).toBeGreaterThan(80);

    socket.answers["room:rejoin"] = { ok: true, seat: 0 };
    await vi.advanceTimersByTimeAsync(2000);
    expect(store.getState()).toMatchObject({ starting: false, reconnected: true });
    const done = socket.eventsOf("room:rejoin").length;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(socket.eventsOf("room:rejoin")).toHaveLength(done);
  });

  it("does not run two retry loops after another drop", async () => {
    saveSession();
    socket.answers["room:rejoin"] = { ok: false, code: "SERVER_STARTING" };
    createStore(socket);
    socket.connectNow();
    await flush();
    socket.dropNow();
    socket.connectNow();
    await flush();
    socket.emitted = [];
    await vi.advanceTimersByTimeAsync(2000);
    expect(socket.eventsOf("room:rejoin")).toHaveLength(1);
  });

  it("an action during a handover is not an error, and the seat stays", async () => {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    socket.fire("state", view({ phase: "playing" }));
    socket.answers["game:pass"] = { ok: false, code: "SERVER_STARTING" };
    await store.pass();
    expect(store.getState()).toMatchObject({ starting: true, error: null, session: SESSION });
  });

  it("create waits for the server and then goes through once", async () => {
    socket.answers["room:create"] = { ok: false, code: "SERVER_STARTING" };
    const store = createStore(socket);
    const created = store.create("An");
    socket.connectNow();
    await vi.advanceTimersByTimeAsync(5000);
    socket.answers["room:create"] = { ok: true, code: "ABCDE", seat: 0, seatToken: "tok" };
    await vi.advanceTimersByTimeAsync(2000);
    expect(await created).toBe(true);
    expect(store.getState()).toMatchObject({ session: SESSION, starting: false, error: null });
  });
});

describe("opening the socket only when needed", () => {
  beforeEach(() => vi.useFakeTimers());

  it("does not connect without a saved session, and connects with one", () => {
    createStore(socket);
    expect(socket.connectCalls).toBe(0);
    saveSession();
    createStore(socket);
    expect(socket.connectCalls).toBe(1);
  });

  it.each([
    ["create", "room:create"],
    ["join", "room:join"],
  ] as const)("%s connects first, then sends", async (method, event) => {
    socket.answers[event] = { ok: true, code: "ABCDE", seat: 0, seatToken: "tok" };
    const store = createStore(socket);
    const done = method === "create" ? store.create("An") : store.join("ABCDE", "An");
    await flush();
    expect(socket.connectCalls).toBe(1);
    expect(socket.eventsOf(event)).toHaveLength(0);
    // A cold start takes longer than any answer may.
    await vi.advanceTimersByTimeAsync(MINUTE);
    socket.connectNow();
    expect(await done).toBe(true);
    expect(socket.eventsOf(event)).toHaveLength(1);
    expect(socket.connected).toBe(true);
  });

  it("a second tap while connecting replaces the first", async () => {
    socket.answers["room:create"] = { ok: true, code: "ABCDE", seat: 0, seatToken: "tok" };
    const store = createStore(socket);
    void store.create("An");
    void store.create("Anh");
    socket.connectNow();
    await flush();
    expect(socket.eventsOf("room:create").map((e) => e.payload)).toEqual([{ name: "Anh" }]);
  });

  it("closes the socket again when joining fails", async () => {
    socket.answers["room:join"] = { ok: false, code: "ROOM_NOT_FOUND" };
    const store = createStore(socket);
    const joined = store.join("ZZZZZ", "An");
    socket.connectNow();
    expect(await joined).toBe(false);
    expect(socket.connected).toBe(false);
    expect(store.getState()).toMatchObject({ wanted: false, error: "ROOM_NOT_FOUND" });
  });

  it("gives up after 2 minutes without a connection", async () => {
    const store = createStore(socket);
    const created = store.create("An");
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(await created).toBe(false);
    expect(socket.disconnectCalls).toBe(1);
    expect(store.getState()).toMatchObject({ wanted: false, error: "NETWORK" });
  });

  it("closes the socket after leaving the room", async () => {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", view());
    await store.leave();
    expect(socket.connected).toBe(false);
    expect(store.getState().wanted).toBe(false);
  });
});

describe("a hidden tab", () => {
  const show = (visibility: "hidden" | "visible") => {
    Object.defineProperty(document, "visibilityState", { value: visibility, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    show("visible");
    Reflect.deleteProperty(document, "visibilityState");
  });

  async function inRoom() {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    socket.fire("state", view({ phase: "playing" }));
    return store;
  }

  it("closes the socket after 10 minutes and rejoins when it is visible again", async () => {
    const store = await inRoom();
    show("hidden");
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
    expect(socket.connected).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.connected).toBe(false);
    expect(savedSession()).toEqual(SESSION);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(socket.connectCalls).toBe(1);

    show("visible");
    expect(socket.connectCalls).toBe(2);
    socket.connectNow();
    await flush();
    expect(socket.eventsOf("room:rejoin")).toHaveLength(2);
    expect(store.getState()).toMatchObject({ session: SESSION, reconnected: true });
  });

  it("keeps the socket when the tab is back within 10 minutes", async () => {
    await inRoom();
    show("hidden");
    await vi.advanceTimersByTimeAsync(9 * MINUTE);
    show("visible");
    await vi.advanceTimersByTimeAsync(9 * MINUTE);
    expect(socket.connected).toBe(true);
    expect(socket.connectCalls).toBe(1);
  });

  it("also stops the reconnect attempts of a tab whose connection was already lost", async () => {
    const store = await inRoom();
    show("hidden");
    socket.dropNow();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(socket.disconnectCalls).toBe(1);
    expect(store.getState().wanted).toBe(false);
    show("visible");
    expect(socket.connectCalls).toBe(2);
  });

  it("counts a tab that was opened in the background", async () => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await inRoom();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(socket.connected).toBe(false);
  });

  it("does not take the seat back from another tab when it becomes visible", async () => {
    await inRoom();
    show("hidden");
    socket.dropNow("io server disconnect");
    await vi.advanceTimersByTimeAsync(11 * MINUTE);
    show("visible");
    expect(socket.connectCalls).toBe(1);
  });
});

describe("the countdown after the tab was hidden", () => {
  const show = (visibility: "hidden" | "visible") => {
    Object.defineProperty(document, "visibilityState", { value: visibility, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const turn = (remainingMs: number) =>
    view({ phase: "playing", whoseTurn: 0, clock: { remainingMs, totalMs: 30_000 } });
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    show("visible");
    Reflect.deleteProperty(document, "visibilityState");
  });

  async function inGame() {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    socket.fire("state", turn(30_000));
    expect(store.getState().clockFrom).toBe(Date.now());
    return store;
  }

  it("is hidden until a fresh state is here, even if old states arrive first", async () => {
    const store = await inGame();
    show("hidden");
    expect(store.getState().clockFrom).toBeNull();
    await vi.advanceTimersByTimeAsync(20_000);

    socket.answers["room:sync"] = "later";
    show("visible");
    socket.fire("state", turn(30_000)); // sent before the phone froze, delivered only now
    expect(store.getState().clockFrom).toBeNull();
    expect(socket.eventsOf("room:sync")).toHaveLength(1);

    const answer = socket.later.shift()!;
    await vi.advanceTimersByTimeAsync(300);
    socket.fire("state", turn(9_700));
    const received = Date.now();
    answer();
    await flush();
    expect(store.getState().view?.clock?.remainingMs).toBe(9_700);
    expect(store.getState().clockFrom).toBe(received);
  });

  it("asks again when there is no answer", async () => {
    const store = await inGame();
    show("hidden");
    socket.answers["room:sync"] = "timeout";
    show("visible");
    await flush();
    expect(store.getState().clockFrom).toBeNull();
    socket.answers["room:sync"] = { ok: true };
    await vi.advanceTimersByTimeAsync(2000);
    expect(socket.eventsOf("room:sync")).toHaveLength(2);
    expect(store.getState().clockFrom).not.toBeNull();
  });

  it("waits for the rejoin when the connection was lost meanwhile", async () => {
    const store = await inGame();
    show("hidden");
    socket.dropNow();
    show("visible");
    await flush();
    expect(socket.eventsOf("room:sync")).toHaveLength(0);
    socket.connectNow();
    await flush();
    expect(socket.eventsOf("room:sync")).toHaveLength(1);
    expect(store.getState().clockFrom).not.toBeNull();
  });

  it("an answer that comes after the tab was hidden again does not count", async () => {
    const store = await inGame();
    show("hidden");
    socket.answers["room:sync"] = "later";
    show("visible");
    show("hidden");
    socket.later.shift()!();
    await flush();
    expect(store.getState().clockFrom).toBeNull();
  });
});

describe("the turn number", () => {
  it("goes back with a play and a pass, as in the state the player saw", async () => {
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", view({ phase: "playing", whoseTurn: 0, turn: 12 }));
    await store.play([{ rank: 5, suit: 0 }]);
    socket.fire("state", view({ phase: "playing", whoseTurn: 0, turn: 14 }));
    await store.pass();
    expect(socket.eventsOf("game:play")[0]?.payload).toEqual({
      cards: [{ rank: 5, suit: 0 }],
      turn: 12,
    });
    expect(socket.eventsOf("game:pass")[0]?.payload).toEqual({ turn: 14 });
  });

  it("is left out for a server that does not send it: an old one refuses unknown fields", async () => {
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", { ...view({ phase: "playing", whoseTurn: 0 }), turn: undefined });
    await store.play([{ rank: 5, suit: 0 }]);
    expect(Object.keys(socket.eventsOf("game:play")[0]?.payload as object)).toEqual(["cards"]);
  });
});

describe("timer and pause", () => {
  it("sends the setting, pause and resume", async () => {
    const store = createStore(socket);
    socket.connectNow();
    await store.setTimer(45);
    await store.setTimer(null);
    await store.pause();
    await store.resume();
    expect(socket.emitted.slice(-4)).toEqual([
      { event: "room:setTimer", payload: { seconds: 45 } },
      { event: "room:setTimer", payload: { seconds: null } },
      { event: "game:pause", payload: undefined },
      { event: "game:resume", payload: undefined },
    ]);
  });

  it("keeps the news of an automatic play for 5 seconds", async () => {
    vi.useFakeTimers();
    const store = createStore(socket);
    const auto = { seat: 1, cards: null };
    socket.fire("turn:auto", auto);
    expect(store.getState().auto).toEqual(auto);
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.getState().auto).toBeNull();
  });

  it("drops a GAME_PAUSED error once the game goes on", async () => {
    socket.answers["game:pass"] = { ok: false, code: "GAME_PAUSED" };
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", view({ phase: "playing", pause: { seat: 1, remainingMs: 9 } }));
    await store.pass();
    expect(store.getState().error).toBe("GAME_PAUSED");
    socket.fire("state", view({ phase: "playing" }));
    expect(store.getState().error).toBeNull();
  });
});

describe("after the server's idle sweep", () => {
  beforeEach(() => vi.useFakeTimers());

  const expectClosedForGood = async (store: ReturnType<typeof createStore>) => {
    expect(store.getState()).toMatchObject({
      session: null,
      view: null,
      kicked: false,
      wanted: false,
      notice: "SESSION_EXPIRED",
    });
    expect(savedSession()).toBeNull();
    const calls = socket.connectCalls;
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(socket.connectCalls).toBe(calls);
    expect(socket.connected).toBe(false);
  };

  it("a connected client goes Home and does not reconnect", async () => {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    socket.fire("state", view());
    socket.fire("room:closed");
    await expectClosedForGood(store);
  });

  it("a client that was away tries once, learns the room is gone, and stops", async () => {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    await flush();
    socket.fire("state", view());
    socket.dropNow();
    socket.answers["room:rejoin"] = { ok: false, code: "ROOM_NOT_FOUND" };
    socket.connectNow();
    await flush();
    expect(socket.eventsOf("room:rejoin")).toHaveLength(2);
    await expectClosedForGood(store);
  });
});

describe("subscribe", () => {
  it("notifies listeners on change and stops after unsubscribe", () => {
    const store = createStore(socket);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    socket.fire("state", view());
    expect(listener).toHaveBeenCalled();
    off();
    listener.mockClear();
    socket.fire("state", view({ seat: 1 }));
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("waiting for the next game, and coming back to a room", () => {
  const former = () => JSON.parse(localStorage.getItem("tienlen.formerSeats") ?? "[]");
  const waiting = waitingViewOf();
  const join = async (store: ReturnType<typeof createStore>, code = "ABCDE") => {
    const joined = store.join(code, "An");
    if (!socket.connected) socket.connectNow();
    expect(await joined).toBe(true);
    return socket.eventsOf("room:join").at(-1)!.payload;
  };

  it("shows the waiting view until the first state of the next game", () => {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("waiting", waiting);
    expect(store.getState()).toMatchObject({ waiting, view: null });
    socket.fire("state", view({ phase: "playing" }));
    expect(store.getState()).toMatchObject({ waiting: null, view: { phase: "playing" } });
  });

  it("keeps the token of a room it left, apart from the session, and sends it on the next join", async () => {
    saveSession();
    const store = createStore(socket);
    socket.connectNow();
    await store.leave();
    expect(localStorage.getItem("tienlen.session")).toBeNull();
    expect(former()).toEqual([SESSION]);

    const reloaded = new FakeSocket();
    createStore(reloaded);
    expect(reloaded.connectCalls).toBe(0);

    socket.answers["room:join"] = { ok: true, seatToken: "new" };
    expect(await join(store)).toEqual({ code: "ABCDE", name: "An", seatToken: "tok" });
    expect(store.getState().session).toEqual({ code: "ABCDE", seatToken: "new" });
    await store.leave();
    expect(former()).toEqual([{ code: "ABCDE", seatToken: "new" }]);
    expect(await join(store, "OTHER")).toEqual({ code: "OTHER", name: "An", seatToken: undefined });
  });

  it("keeps only the 5 newest rooms, and survives a corrupt value", async () => {
    localStorage.setItem("tienlen.formerSeats", '[{"code":3},null,"x"]');
    const store = createStore(socket);
    for (const code of ["AAAAA", "BBBBB", "CCCCC", "DDDDD", "EEEEE", "FFFFF"]) {
      socket.answers["room:join"] = { ok: true, seatToken: `t-${code}` };
      await join(store, code);
      await store.leave();
    }
    expect(former().map((s: { code: string }) => s.code)).toEqual([
      "FFFFF",
      "EEEEE",
      "DDDDD",
      "CCCCC",
      "BBBBB",
    ]);
    localStorage.setItem("tienlen.formerSeats", "{nope");
    expect(await join(store, "AAAAA")).toMatchObject({ seatToken: undefined });
  });

  it("keeps the token too when only the answer to the leaving was lost", async () => {
    vi.useFakeTimers();
    saveSession();
    createStore(socket);
    socket.answers["room:rejoin"] = { ok: false, code: "INVALID_TOKEN" };
    socket.connectNow();
    await flush();
    expect(former()).toEqual([SESSION]);
  });

  it("a tab whose place another tab took over does not touch what that one saved", async () => {
    vi.useFakeTimers();
    saveSession();
    createStore(socket);
    const newer = JSON.stringify({ code: "ABCDE", seatToken: "newer" });
    localStorage.setItem("tienlen.session", newer);
    socket.answers["room:rejoin"] = { ok: false, code: "INVALID_TOKEN" };
    socket.connectNow();
    await flush();
    expect(localStorage.getItem("tienlen.session")).toBe(newer);
    expect(former()).toEqual([]);
  });

  it("tells for a moment who joined", () => {
    vi.useFakeTimers();
    const store = createStore(socket);
    socket.fire("player:joined", { name: "Bo", back: true });
    expect(store.getState().joined).toEqual({ name: "Bo", back: true });
    vi.advanceTimersByTime(5000);
    expect(store.getState().joined).toBeNull();
  });
});
