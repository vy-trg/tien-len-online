import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StateView } from "../protocol";
import { FakeSocket } from "../testing/fakeSocket";
import { createStore } from "./store";

const view = (over: Partial<StateView> = {}): StateView => ({
  phase: "lobby",
  gameId: "room:1",
  myStats: null,
  seat: 0,
  host: 0,
  players: [],
  hand: [],
  table: null,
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
    await store.join("ABCDE", "Bo");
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
    socket.answers["room:leave"] = { ok: false, code: "GAME_IN_PROGRESS" };
    const store = createStore(socket);
    socket.connectNow();
    socket.fire("state", view({ phase: "playing" }));
    await store.leave();
    expect(store.getState().session).toEqual(SESSION);
    expect(store.getState().view).not.toBeNull();
    expect(store.getState().error).toBe("GAME_IN_PROGRESS");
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
