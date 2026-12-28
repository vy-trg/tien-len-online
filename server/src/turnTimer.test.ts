import { cardValue } from "@tien-len/rules";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameEvent } from "./game/events";
import { IDLE_MS } from "./rooms";
import { createFakeServer, move, type FakeClient, type FakeServer } from "./testing/fakeRoom";

const SECOND = 1000;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const log = (s: FakeServer): GameEvent[] => [...s.store.logs.values()][0]!.events;
const moves = (s: FakeServer) =>
  log(s).filter((e) => e.type === "Played" || e.type === "Passed") as Extract<
    GameEvent,
    { type: "Played" | "Passed" }
  >[];
const onTurn = (clients: FakeClient[]) => {
  const { whoseTurn } = clients[0]!.view;
  return clients.find((c) => c.view.seat === whoseTurn)!;
};

async function started(humans = 2, bots = 0, seconds?: number | null) {
  const s = createFakeServer();
  const clients = await s.lobby(humans, bots);
  if (seconds !== undefined) await clients[0]!.send("room:setTimer", { seconds });
  expect(await clients[0]!.send("game:start")).toMatchObject({ ok: true });
  return { s, clients };
}

/** Two humans and a bot, stopped when the bot is about to move. */
async function botsTurn() {
  const { s, clients } = await started(2, 1);
  for (let i = 0; i < 40 && clients[0]!.view.whoseTurn !== 2; i++) await move(onTurn(clients));
  expect(clients[0]!.view.whoseTurn).toBe(2);
  return { s, clients };
}

describe("the turn timer setting", () => {
  it("is 30 seconds by default, and everyone sees the host change it", async () => {
    const s = createFakeServer();
    const [host, guest] = (await s.lobby(2)) as [FakeClient, FakeClient];
    expect(guest.view.turnSeconds).toBe(30);
    for (const seconds of [45, 60, null, 30]) {
      expect(await host.send("room:setTimer", { seconds })).toMatchObject({ ok: true });
      expect(guest.view.turnSeconds).toBe(seconds);
    }
    expect(await guest.send("room:setTimer", { seconds: 60 })).toMatchObject({ code: "NOT_HOST" });
    for (const seconds of [0, 31, "30", undefined]) {
      expect(await host.send("room:setTimer", { seconds })).toMatchObject({
        code: "INVALID_PAYLOAD",
      });
    }
  });

  it("cannot change during a game, and can on the Results screen", async () => {
    const { s, clients } = await started(2);
    const host = clients[0]!;
    expect(await host.send("room:setTimer", { seconds: 60 })).toMatchObject({
      code: "GAME_ALREADY_STARTED",
    });
    for (let i = 0; i < 200 && host.view.phase === "playing"; i++) {
      await move(onTurn(clients));
      await wait(200);
    }
    expect(host.view.phase).toBe("finished");
    expect(s.rooms.all()[0]!.clock).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    expect(await host.send("room:setTimer", { seconds: 60 })).toMatchObject({ ok: true });
    await host.send("game:again");
    expect(host.view.clock).toMatchObject({ remainingMs: 60 * SECOND, totalMs: 60 * SECOND });
  });
});

describe("when a player's time runs out", () => {
  it("leads the required card in the first game, one second after zero, and says so", async () => {
    const { s, clients } = await started();
    const leader = onTurn(clients);
    const required = leader.view.requiredCard!;
    await wait(30 * SECOND + 999);
    expect(moves(s)).toHaveLength(0);
    await wait(1);
    expect(moves(s)).toEqual([
      { type: "Played", payload: { seat: leader.view.seat, cards: [required], auto: true } },
    ]);
    for (const c of clients) {
      expect(c.of("turn:auto")).toEqual([{ seat: leader.view.seat, cards: [required] }]);
    }
    expect(leader.view.myAuto).toMatchObject({ cards: [required] });
    expect(onTurn(clients).view.myAuto).toBeNull();
  });

  it("passes when there is a play to beat, and leads the lowest card on an empty table", async () => {
    const { s, clients } = await started();
    await move(onTurn(clients));
    const slow = onTurn(clients);
    await wait(31 * SECOND);
    expect(moves(s).at(-1)).toEqual({
      type: "Passed",
      payload: { seat: slow.view.seat, auto: true },
    });
    expect(slow.view.myAuto).toMatchObject({ cards: null });

    const leader = onTurn(clients);
    expect(leader.view.table).toBeNull();
    const lowest = [...leader.view.hand].sort((a, b) => cardValue(a) - cardValue(b))[0];
    await wait(31 * SECOND);
    expect(moves(s).at(-1)).toMatchObject({ type: "Played", payload: { cards: [lowest] } });
  });

  it("forgets the note about an automatic play once the player moves", async () => {
    const { clients } = await started();
    const slow = onTurn(clients);
    await wait(31 * SECOND);
    expect(slow.view.myAuto).not.toBeNull();
    await clients.find((c) => c !== slow)!.send("game:pass");
    await move(slow);
    expect(slow.view.myAuto).toBeNull();
  });

  it("plays a whole game for players who never move", async () => {
    const { s, clients } = await started();
    await wait(60 * 60 * SECOND);
    expect(clients[0]!.view.phase).toBe("finished");
    expect(moves(s).every((e) => e.payload.auto)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("tries again when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { s } = await started();
    s.store.failNext = true;
    await wait(31 * SECOND);
    expect(moves(s)).toHaveLength(0);
    await wait(2 * SECOND);
    expect(moves(s)).toHaveLength(1);
  });

  it("does nothing when the timer is off", async () => {
    const { s, clients } = await started(2, 0, null);
    await wait(20 * 60 * SECOND);
    expect(moves(s)).toHaveLength(0);
    expect(clients[0]!.view).toMatchObject({ turnSeconds: null, clock: null });
  });
});

describe("a play and a timeout at the same moment", () => {
  it("counts a play in the extra second", async () => {
    const { s, clients } = await started();
    await wait(30 * SECOND + 990);
    expect(await move(onTurn(clients))).toMatchObject({ ok: true });
    await wait(500);
    expect(moves(s)).toHaveLength(1);
    expect(moves(s)[0]!.payload.auto).toBeUndefined();
  });

  it("the play first: the timeout already waiting in the queue does nothing", async () => {
    const { s, clients } = await started();
    const player = onTurn(clients);
    await wait(30 * SECOND + 990);
    let open!: () => void;
    s.store.gate = new Promise((r) => (open = r));
    const played = move(player);
    await wait(100); // the timeout fires while the play is being written
    open();
    s.store.gate = undefined;
    expect(await played).toMatchObject({ ok: true });
    await wait(0);
    expect(moves(s)).toHaveLength(1);
    expect(moves(s)[0]!.payload.auto).toBeUndefined();
  });

  it("the timeout first: the play is refused and the turn counts once", async () => {
    const { s, clients } = await started();
    const player = onTurn(clients);
    let open!: () => void;
    s.store.gate = new Promise((r) => (open = r));
    await wait(31 * SECOND);
    const late = move(player);
    open();
    s.store.gate = undefined;
    expect(await late).toMatchObject({ ok: false, code: "TURN_OVER" });
    expect(moves(s)).toHaveLength(1);
    expect(moves(s)[0]!.payload.auto).toBe(true);
  });
});

describe("a play or pass that was meant for an earlier turn", () => {
  /** A player who ran out of time, and whose turn it is again with a play to beat. */
  async function nextTurn() {
    const { s, clients } = await started();
    await move(onTurn(clients));
    const player = onTurn(clients);
    const { turn } = player.view;
    await wait(62 * SECOND); // the player passes and the other one leads, both automatically
    expect(onTurn(clients)).toBe(player);
    expect(player.view.table).not.toBeNull();
    expect(player.view.turn).not.toBe(turn);
    const highest = [...player.view.hand].sort((a, b) => cardValue(b) - cardValue(a))[0]!;
    return { s, clients, player, turn, highest };
  }

  it("a delayed pass is refused, and the player can still move", async () => {
    const { s, player, turn } = await nextTurn();
    const before = moves(s).length;
    expect(await player.send("game:pass", { turn })).toMatchObject({ code: "TURN_OVER" });
    expect(moves(s)).toHaveLength(before);
    expect(await player.send("game:pass", { turn: player.view.turn })).toMatchObject({ ok: true });
  });

  it("a delayed play is refused, even though it would be legal now", async () => {
    const { s, player, turn, highest } = await nextTurn();
    const before = moves(s).length;
    const cards = [highest];
    expect(await player.send("game:play", { cards, turn })).toMatchObject({ code: "TURN_OVER" });
    expect(moves(s)).toHaveLength(before);
    expect(player.view.hand).toContainEqual(highest);
    expect(await player.send("game:play", { cards, turn: player.view.turn })).toMatchObject({
      ok: true,
    });
  });

  it("is refused as over, not as paused, while the next turn is paused", async () => {
    const { clients, player, turn } = await nextTurn();
    await clients[0]!.send("game:pause");
    expect(await player.send("game:pass", { turn })).toMatchObject({ code: "TURN_OVER" });
  });

  it("a tab from before the turn number still works", async () => {
    const { player, highest } = await nextTurn();
    expect(await player.send("game:play", { cards: [highest] })).toMatchObject({ ok: true });
    const again = await nextTurn();
    expect(await again.player.send("game:pass")).toMatchObject({ ok: true });
  });

  it("the turn stays the same through a pause, a reconnect and a restart", async () => {
    const { s, clients } = await started();
    const player = onTurn(clients);
    const { turn } = player.view;
    expect(turn).toEqual(expect.any(Number));
    await player.send("game:pause");
    await player.send("game:resume");
    expect(player.view.turn).toBe(turn);
    const back = await s.rejoin(player);
    expect(back.view.turn).toBe(turn);
    const restarted = await (await s.restart()).rejoin(back);
    expect(restarted.view.turn).toBe(turn);
    const cards = [restarted.view.requiredCard!];
    expect(await restarted.send("game:play", { cards, turn })).toMatchObject({ ok: true });
  });

  it("a play made before a pause counts after it", async () => {
    const { clients } = await started();
    const player = onTurn(clients);
    await player.send("game:pause");
    await player.send("game:resume");
    expect(await move(player)).toMatchObject({ ok: true });
  });

  it("there is no turn number outside a game, and a bad one is refused", async () => {
    const s = createFakeServer();
    const [host] = (await s.lobby(2)) as [FakeClient];
    expect(host.view.turn).toBeNull();
    await host.send("game:start");
    for (const turn of [-1, 1.5, "3"]) {
      expect(await host.send("game:pass", { turn })).toMatchObject({ code: "INVALID_PAYLOAD" });
    }
  });
});

describe("the clock", () => {
  it("tells everyone, also a new connection, how much time is left", async () => {
    const { s, clients } = await started();
    expect(clients[1]!.view.clock).toEqual({ remainingMs: 30 * SECOND, totalMs: 30 * SECOND });
    await wait(12 * SECOND);
    const back = await s.rejoin(clients[1]!);
    expect(back.view.clock).toEqual({ remainingMs: 18 * SECOND, totalMs: 30 * SECOND });
  });

  it("sends a fresh state on request, to that player only", async () => {
    const { clients } = await started();
    await wait(12 * SECOND);
    const before = clients.map((c) => c.of("state").length);
    expect(await clients[0]!.send("room:sync")).toMatchObject({ ok: true });
    expect(clients[0]!.view.clock!.remainingMs).toBe(18 * SECOND);
    expect(clients.map((c) => c.of("state").length)).toEqual([before[0]! + 1, before[1]]);
  });

  it("never shows less than zero during the extra second", async () => {
    const { clients } = await started();
    await wait(30 * SECOND + 500);
    await clients[0]!.send("room:sync");
    expect(clients[0]!.view.clock!.remainingMs).toBe(0);
  });

  it("starts again at full time for the next player, and bots have none", async () => {
    const { clients } = await botsTurn();
    expect(clients[0]!.view.clock).toBeNull();
    await wait(700);
    expect(clients[0]!.view.clock).toMatchObject({ remainingMs: 30 * SECOND });
  });

  it("stops while no human is connected, then goes on with at least 10 seconds", async () => {
    const { s, clients } = await started();
    await wait(25 * SECOND);
    for (const c of clients) c.drop();
    await wait(10 * 60 * SECOND);
    expect(moves(s)).toHaveLength(0);
    const back = await s.rejoin(clients[0]!);
    expect(back.view.clock!.remainingMs).toBe(10 * SECOND);
    await wait(11 * SECOND);
    expect(moves(s)).toHaveLength(1);
  });

  it("keeps running for a player who is away while someone else is there", async () => {
    const { s, clients } = await started();
    onTurn(clients).drop();
    await wait(31 * SECOND);
    expect(moves(s)).toHaveLength(1);
  });
});

describe("pausing", () => {
  it("anyone with cards can pause on anyone's turn; plays and passes are refused", async () => {
    const { s, clients } = await started();
    const player = onTurn(clients);
    const other = clients.find((c) => c !== player)!;
    await wait(12 * SECOND);
    expect(await other.send("game:pause")).toMatchObject({ ok: true });
    for (const c of clients) {
      expect(c.view.pause).toEqual({ seat: other.view.seat, remainingMs: 300 * SECOND });
      expect(c.view.clock!.remainingMs).toBe(18 * SECOND);
    }
    expect(await move(player)).toMatchObject({ ok: false, code: "GAME_PAUSED" });
    expect(await player.send("game:pass")).toMatchObject({ ok: false, code: "GAME_PAUSED" });
    await wait(60 * SECOND);
    expect(moves(s)).toHaveLength(0);

    expect(await player.send("game:resume")).toMatchObject({ ok: false, code: "NOT_YOUR_PAUSE" });
    expect(await other.send("game:resume")).toMatchObject({ ok: true });
    expect(player.view.pause).toBeNull();
    expect(player.view.clock!.remainingMs).toBe(18 * SECOND);
    await wait(19 * SECOND);
    expect(moves(s)).toHaveLength(1);
  });

  it("gives at least 10 seconds after resuming", async () => {
    const { clients } = await started();
    await wait(28 * SECOND);
    await clients[0]!.send("game:pause");
    await clients[0]!.send("game:resume");
    expect(clients[0]!.view.clock!.remainingMs).toBe(10 * SECOND);
  });

  it("resumes by itself after 5 minutes", async () => {
    const { clients } = await started();
    await clients[0]!.send("game:pause");
    await wait(300 * SECOND - 1);
    expect(clients[1]!.view.pause).not.toBeNull();
    await wait(1);
    expect(clients[1]!.view.pause).toBeNull();
    expect(clients[1]!.view.clock!.remainingMs).toBe(30 * SECOND);
    // Tapping Resume just after that is not an error.
    expect(await clients[0]!.send("game:resume")).toMatchObject({ ok: true });
  });

  it("stops a bot that was about to move, and the bot moves after the pause", async () => {
    const { s, clients } = await botsTurn();
    const before = moves(s).length;
    await wait(300);
    await clients[0]!.send("game:pause");
    await wait(60 * SECOND);
    expect(moves(s)).toHaveLength(before);
    await clients[0]!.send("game:resume");
    await wait(700);
    expect(moves(s)).toHaveLength(before + 1);
  });

  it("holds back a bot move that was already queued behind the pause", async () => {
    const { s, clients } = await botsTurn();
    const before = moves(s).length;
    const room = s.rooms.all()[0]!;
    let open!: () => void;
    void room.run(() => new Promise<void>((r) => (open = r)));
    const paused = clients[0]!.send("game:pause");
    await wait(700);
    open();
    expect(await paused).toMatchObject({ ok: true });
    await wait(5 * SECOND);
    expect(moves(s)).toHaveLength(before);
    await clients[0]!.send("game:resume");
    await wait(700);
    expect(moves(s)).toHaveLength(before + 1);
  });

  it("just before time runs out: the queued timeout does nothing, even after a resume", async () => {
    const { s, clients } = await started();
    const room = s.rooms.all()[0]!;
    await wait(30 * SECOND + 990);
    let open!: () => void;
    void room.run(() => new Promise<void>((r) => (open = r)));
    const paused = clients[0]!.send("game:pause");
    const resumed = clients[0]!.send("game:resume");
    await wait(100); // the timeout now waits behind both
    open();
    expect([await paused, await resumed]).toMatchObject([{ ok: true }, { ok: true }]);
    await wait(0);
    expect(moves(s)).toHaveLength(0);
    expect(clients[0]!.view.clock!.remainingMs).toBe(10 * SECOND);
  });

  it("just after time ran out: the automatic play counts and the next turn is paused", async () => {
    const { s, clients } = await started();
    let open!: () => void;
    s.store.gate = new Promise((r) => (open = r));
    await wait(31 * SECOND);
    const paused = clients[0]!.send("game:pause");
    open();
    s.store.gate = undefined;
    expect(await paused).toMatchObject({ ok: true });
    await wait(60 * SECOND);
    expect(moves(s)).toHaveLength(1);
    expect(clients[0]!.view.clock!.remainingMs).toBe(30 * SECOND);
  });

  it("two players at once: the first one counts, the second keeps their pauses", async () => {
    const { clients } = await started();
    const [a, b] = clients as [FakeClient, FakeClient];
    const [first, second] = await Promise.all([a.send("game:pause"), b.send("game:pause")]);
    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: false, code: "GAME_PAUSED" });
    expect(b.view.pause!.seat).toBe(a.view.seat);
    await a.send("game:resume");
    for (let i = 0; i < 3; i++) {
      expect(await b.send("game:pause")).toMatchObject({ ok: true });
      await b.send("game:resume");
      await wait(SECOND);
    }
  });

  it.each([30, null])("allows 3 pauses per player and game (timer %s)", async (seconds) => {
    const { clients } = await started(2, 0, seconds);
    const [a, b] = clients as [FakeClient, FakeClient];
    for (let i = 0; i < 3; i++) {
      expect(await a.send("game:pause")).toMatchObject({ ok: true });
      expect(await move(onTurn(clients))).toMatchObject({ code: "GAME_PAUSED" });
      expect(await a.send("game:resume")).toMatchObject({ ok: true });
      await wait(SECOND);
    }
    expect(await a.send("game:pause")).toMatchObject({ ok: false, code: "PAUSE_LIMIT" });
    expect(await b.send("game:pause")).toMatchObject({ ok: true });
    await b.send("game:resume");
    for (let i = 0; i < 200 && a.view.phase === "playing"; i++) {
      await move(onTurn(clients));
      await wait(200);
    }
    await a.send("game:again");
    expect(await a.send("game:pause")).toMatchObject({ ok: true });
  });

  it("with the timer off also ends by itself", async () => {
    const { clients } = await started(2, 0, null);
    await clients[0]!.send("game:pause");
    expect(clients[1]!.view.pause!.remainingMs).toBe(300 * SECOND);
    await wait(300 * SECOND);
    expect(clients[1]!.view.pause).toBeNull();
    expect(await move(onTurn(clients))).toMatchObject({ ok: true });
  });

  it("is refused outside a game and for a player without cards", async () => {
    const s = createFakeServer();
    const clients = await s.lobby(3);
    expect(await clients[0]!.send("game:pause")).toMatchObject({ code: "GAME_NOT_PLAYING" });
    await clients[0]!.send("game:start");
    for (let i = 0; i < 300 && clients[0]!.view.finishOrder.length === 0; i++) {
      await move(onTurn(clients));
      await wait(200);
    }
    const [first] = clients[0]!.view.finishOrder;
    expect(clients[0]!.view.phase).toBe("playing");
    expect(await clients[first!]!.send("game:pause")).toMatchObject({ code: "PAUSE_NOT_ALLOWED" });
  });

  it("ends 30 seconds after the player who paused is gone", async () => {
    const { clients } = await started();
    const [a, b] = clients as [FakeClient, FakeClient];
    await a.send("game:pause");
    await wait(10 * SECOND);
    a.drop();
    await wait(0);
    expect(b.view.pause!.remainingMs).toBe(30 * SECOND);
    await wait(30 * SECOND);
    expect(b.view.pause).toBeNull();
  });

  it("goes on when that player is back in time, up to the same 5 minutes", async () => {
    const { s, clients } = await started();
    const [a, b] = clients as [FakeClient, FakeClient];
    await a.send("game:pause");
    await wait(10 * SECOND);
    a.drop();
    await wait(29 * SECOND);
    const back = await s.rejoin(a);
    expect(back.view.pause).toEqual({ seat: a.view.seat, remainingMs: 261 * SECOND });
    await wait(261 * SECOND - 1);
    expect(b.view.pause).not.toBeNull();
    await wait(1);
    expect(b.view.pause).toBeNull();
  });

  it("someone else leaving and returning changes nothing", async () => {
    const { s, clients } = await started();
    const [a, b] = clients as [FakeClient, FakeClient];
    await a.send("game:pause");
    b.drop();
    await wait(60 * SECOND);
    const back = await s.rejoin(b);
    expect(back.view.pause!.remainingMs).toBe(240 * SECOND);
  });

  it("counts as activity, so a long pause does not close the room", async () => {
    const { s, clients } = await started(2, 0, null);
    await wait(IDLE_MS - 60 * SECOND);
    await clients[0]!.send("game:pause");
    await wait(120 * SECOND);
    expect(s.rooms.sweep(Date.now())).toEqual([]);
  });
});

describe("cancelling every timer", () => {
  it.each(["clock", "pause"] as const)("when a room is closed (%s)", async (what) => {
    const { s, clients } = await started();
    if (what === "pause") await clients[0]!.send("game:pause");
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    expect(s.rooms.sweep(Date.now() + IDLE_MS)).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["clock", "pause"] as const)("on shutdown or a lost lock (%s)", async (what) => {
    const { s, clients } = await started();
    if (what === "pause") await clients[0]!.send("game:pause");
    s.setActive(false);
    s.handlers.stopTimers();
    await s.handlers.drain();
    expect(vi.getTimerCount()).toBe(0);
    await wait(10 * 60 * SECOND);
    expect(moves(s)).toHaveLength(0);
  });

  it("a pause accepted just before a shutdown arms nothing", async () => {
    const { s, clients } = await started();
    const paused = clients[0]!.send("game:pause");
    s.setActive(false);
    s.handlers.stopTimers();
    await s.handlers.drain();
    await paused;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("after a restart", () => {
  it("keeps the setting and gives the turn its full time, once somebody is back", async () => {
    const { s, clients } = await started(2, 0, 45);
    await wait(40 * SECOND);
    const next = await s.restart();
    await wait(5 * 60 * SECOND);
    expect(moves(s)).toHaveLength(0);
    const back = await next.rejoin(clients[0]!);
    expect(back.view.turnSeconds).toBe(45);
    expect(back.view.clock).toEqual({ remainingMs: 45 * SECOND, totalMs: 45 * SECOND });
    await wait(46 * SECOND);
    expect(moves(s)).toHaveLength(1);
  });

  it("ends a pause", async () => {
    const { s, clients } = await started();
    await clients[0]!.send("game:pause");
    const next = await s.restart();
    const back = await next.rejoin(clients[0]!);
    expect(back.view.pause).toBeNull();
    expect(back.view.clock!.remainingMs).toBe(30 * SECOND);
  });

  it("a room from an old log has no timer, until the host turns it on", async () => {
    const s = createFakeServer();
    const clients = await s.lobby(2);
    log(s)[0] = { type: "GameCreated", payload: {} }; // as written before the timer existed
    const next = await s.restart();
    const [a, b] = [await next.rejoin(clients[0]!), await next.rejoin(clients[1]!)];
    expect(b.view.turnSeconds).toBeNull();
    await a.send("game:start");
    await wait(10 * 60 * SECOND);
    expect(moves(s)).toHaveLength(0);
    expect(b.view.clock).toBeNull();
  });
});
