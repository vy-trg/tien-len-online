import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replay, type GameEvent } from "./game/events";
import { createFakeServer, move, type FakeClient, type FakeServer } from "./testing/fakeRoom";

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Every client and server of the current test, for the checks after it. */
let servers: FakeServer[] = [];
let everyone: FakeClient[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  servers = [];
  everyone = [];
});
afterEach(() => {
  vi.useRealTimers();
  // True for every test in this file: the log says it all, and nobody was sent a secret.
  for (const s of servers) {
    for (const r of s.rooms.all())
      expect(replay(s.store.logs.get(r.gameId)!.events)).toEqual(r.state);
  }
  const secrets = everyone.map((c) => c.seatToken).filter((t) => t.length === 64);
  for (const client of everyone) {
    const sent = JSON.stringify(client.received);
    for (const token of secrets) {
      expect(sent).not.toContain(token);
      expect(sent).not.toContain(sha256(token));
    }
    expect(JSON.stringify(client.of("waiting"))).not.toMatch(/"(hand|cards|cardCount|rank)"/);
  }
});

const log = (s: FakeServer): GameEvent[] => [...s.store.logs.values()][0]!.events;
const room = (s: FakeServer) => s.rooms.all()[0]!;
const names = (c: FakeClient) => c.view.players.map((p) => p.name);

async function lobby(humans: number, bots = 0) {
  const s = createFakeServer();
  const clients = await s.lobby(humans, bots);
  servers.push(s);
  everyone.push(...clients);
  return { s, code: clients[0]!.code, clients: clients as [FakeClient, ...FakeClient[]] };
}

async function started(humans: number, bots = 0, match = false) {
  const made = await lobby(humans, bots);
  const [host] = made.clients;
  if (match) await host.send("room:setMatch", { target: 10 });
  expect(await host.send("game:start")).toMatchObject({ ok: true });
  return made;
}

async function join(s: FakeServer, code: string, name: string, token?: string) {
  const client = await s.join(code, name, token);
  everyone.push(client);
  return client;
}

const phase = (s: FakeServer) => room(s).state.phase;

/** Plays with the people who have a seat until the game is over. */
async function finish(s: FakeServer, clients: FakeClient[]) {
  for (let i = 0; i < 600 && phase(s) === "playing"; i++) {
    const { game } = room(s).state;
    const mover = clients.find((c) => c.view?.seat === game!.whoseTurn);
    if (mover) await move(mover);
    await wait(mover ? 200 : 700);
  }
  expect(phase(s)).toBe("finished");
  await wait(1000); // a new second for the rate limit
}

const again = async (host: FakeClient) => {
  expect(await host.send("game:again")).toMatchObject({ ok: true });
  await wait(1000);
};

describe("joining", () => {
  it("in the lobby: a seat at once, as before", async () => {
    const { s, code, clients } = await lobby(2);
    const late = await join(s, code, "An");
    expect(late.answer).toMatchObject({ ok: true, seat: 2 });
    expect(names(clients[0])).toEqual(["P0", "P1", "An"]);
    expect(clients[0].of("player:joined")).toEqual([]);
  });

  it("a lobby full of bots: the bot added last makes room", async () => {
    const { s, code, clients } = await lobby(1, 3);
    const an = await join(s, code, "An");
    expect(an.answer).toMatchObject({ ok: true, seat: 3 });
    expect(names(an)).toEqual(["P0", "Bot 1", "Bot 2", "An"]);
    await join(s, code, "Bo");
    await join(s, code, "Chi");
    expect(names(clients[0])).toEqual(["P0", "An", "Bo", "Chi"]);
    expect(an.view.seat).toBe(1);
    expect((await join(s, code, "Dung")).answer).toMatchObject({ code: "ROOM_FULL" });
  });

  it("while a game runs: waits, the game does not change, and the table is told", async () => {
    const { s, code, clients } = await started(2, 2);
    const [host] = clients;
    const { turn, whoseTurn, players, hand } = host.view;
    const an = await join(s, code, "An");
    expect(an.answer).toMatchObject({ ok: true });
    expect(an.answer).not.toHaveProperty("seat");
    expect(host.view).toMatchObject({ turn, whoseTurn, players, hand });
    expect(host.view.waiting).toMatchObject([{ name: "An", score: 0, back: false, host: false }]);
    expect(host.of("player:joined")).toEqual([{ name: "An", back: false }]);
    expect(an.of("state")).toEqual([]);
    expect(an.waiting).toMatchObject({ phase: "playing", me: 0, waiting: [{ id: 0 }] });
    expect(an.waiting.players.map((p) => [p.name, p.host])).toEqual([
      ["P0", true],
      ["P1", false],
      ["Bot 1", false],
      ["Bot 2", false],
    ]);
  });

  it("cannot play, pass, pause or use what is the host's", async () => {
    const { s, code } = await started(2);
    const an = await join(s, code, "An");
    const before = log(s).length;
    for (const [event, payload] of [
      ["game:play", { cards: [{ rank: 3, suit: 0 }] }],
      ["game:pass", {}],
      ["game:pause", {}],
    ] as const) {
      expect(await an.send(event, payload)).toMatchObject({ code: "GAME_NOT_PLAYING" });
    }
    await wait(1000);
    expect(await an.send("game:again")).toMatchObject({ code: "NOT_HOST" });
    expect(await an.send("game:start")).toMatchObject({ code: "NOT_HOST" });
    expect(await an.send("room:addBot", { difficulty: "easy" })).toMatchObject({
      code: "NOT_HOST",
    });
    expect(await an.send("room:pickBot", { waiting: 0, seat: 1 })).toMatchObject({
      code: "NOT_HOST",
    });
    expect(log(s)).toHaveLength(before);
  });

  it("on the results: waits too, and is dealt in with 0 points, also in a match", async () => {
    for (const match of [false, true]) {
      const { s, code, clients } = await started(2, 0, match);
      await finish(s, clients);
      const an = await join(s, code, "An");
      expect(an.waiting.phase).toBe("finished");
      await again(clients[0]);
      expect(an.view).toMatchObject({ phase: "playing", seat: 2, waiting: [] });
      expect(an.view.hand).toHaveLength(13);
      expect(an.view.players[2]).toMatchObject({ name: "An", score: 0, bot: false });
      if (match) expect(an.view.match!.points![2]).toBe(0);
      await finish(s, [...clients, an]);
      expect(an.view.finishOrder).toHaveLength(3);
    }
  });

  it("four real people are a full room, whoever waits; bots and people who left are not", async () => {
    const { s, code, clients } = await started(3, 1);
    const an = await join(s, code, "An");
    expect(an.answer).toMatchObject({ ok: true });
    expect((await join(s, code, "Bo")).answer).toMatchObject({ code: "ROOM_FULL" });
    await clients[2]!.send("room:leave");
    expect((await join(s, code, "Bo")).answer).toMatchObject({ ok: true });
    expect((await join(s, code, "Chi")).answer).toMatchObject({ code: "ROOM_FULL" });
    await an.send("room:leave");
    expect((await join(s, code, "Chi")).answer).toMatchObject({ ok: true });
  });

  it("two joins at once from one connection make one player", async () => {
    const { s, code } = await started(2);
    const client = s.open();
    const both = await Promise.all([
      client.send("room:join", { code, name: "An" }),
      client.send("room:join", { code, name: "An" }),
    ]);
    expect(both).toMatchObject([{ ok: true }, { code: "ALREADY_IN_ROOM" }]);
    expect(room(s).state.waiting).toHaveLength(1);
  });
});

describe("who plays the next game", () => {
  it("free seats first; then the bot added last goes, unless the host chooses another", async () => {
    const { s, code, clients } = await started(2, 2);
    const [host, p1] = clients as [FakeClient, FakeClient];
    const [an, bo] = [await join(s, code, "An"), await join(s, code, "Bo")];
    await finish(s, clients);
    const replaces = (c = p1) => c.view.waiting.map((w) => w.replaces);
    expect(replaces()).toEqual([3, 2]);

    expect(await p1.send("room:pickBot", { waiting: 0, seat: 2 })).toMatchObject({
      code: "NOT_HOST",
    });
    for (const wrong of [
      { waiting: 0, seat: 1 },
      { waiting: 7, seat: 2 },
    ]) {
      expect(await host.send("room:pickBot", wrong)).toMatchObject({ code: "CANNOT_REPLACE" });
    }
    expect(await host.send("room:pickBot", { waiting: 0, seat: 9 })).toMatchObject({
      code: "INVALID_PAYLOAD",
    });
    // The bots change places, and everyone sees it.
    expect(await host.send("room:pickBot", { waiting: 0, seat: 2 })).toMatchObject({ ok: true });
    expect(replaces()).toEqual([2, 3]);
    expect(an.waiting.waiting.map((w) => w.replaces)).toEqual([2, 3]);
    // Taken back when there is a free seat after all.
    await p1.send("room:leave");
    expect(replaces(host)).toEqual([null, 3]);

    await again(host);
    expect(names(host)).toEqual(["P0", "Bot 1", "Bo", "An"]);
    expect([an.view.seat, bo.view.seat]).toEqual([3, 2]);
    expect(an.view.players[2]).toMatchObject({ bot: false, score: 0 });
    await finish(s, [host, an, bo]);
  });

  it("starts with the usual bot when the host chooses nothing", async () => {
    const { s, code, clients } = await started(1, 3);
    const an = await join(s, code, "An");
    await finish(s, clients);
    await again(clients[0]);
    expect(names(an)).toEqual(["P0", "Bot 1", "Bot 2", "An"]);
    const best = replay(log(s)).game!.whoseTurn;
    expect(best).not.toBe(3);
  });

  it("adding a bot counts who waits, and never makes two bots with one name", async () => {
    const { s, code, clients } = await started(1, 2);
    const [host] = clients;
    await join(s, code, "An");
    await finish(s, clients);
    expect(await host.send("room:addBot", { difficulty: "hard" })).toMatchObject({
      code: "ROOM_FULL",
    });
    await join(s, code, "Bo");
    expect(await host.send("room:pickBot", { waiting: 1, seat: 1 })).toMatchObject({ ok: true });
    await again(host);
    expect(names(host)).toEqual(["P0", "Bo", "Bot 2", "An"]);
    await finish(
      s,
      everyone.filter((c) => c.view),
    );
    const an = everyone.find((c) => c.view.seat === 3)!;
    await an.send("room:leave");
    expect(await host.send("room:addBot", { difficulty: "easy" })).toMatchObject({ ok: true });
    expect(host.view.players.at(-1)!.name).toBe("Bot 1");
  });

  it("one person and one who waits are enough, and the lowest card leads if all are new", async () => {
    const { s, code, clients } = await started(2);
    const an = await join(s, code, "An");
    const bo = await join(s, code, "Bo");
    await clients[0].send("room:leave");
    await clients[1]!.send("room:leave");
    expect(phase(s)).toBe("finished");
    await again(an);
    expect(names(bo)).toEqual(["An", "Bo"]);
    expect(an.view.host).toBe(0);
    const { game } = room(s).state;
    const lowest = game!.hands.map((h) => Math.min(...h.map((c) => c.rank * 4 + c.suit)));
    expect(game!.whoseTurn).toBe(lowest.indexOf(Math.min(...lowest)));
    expect(game!.requiredCard).toBeNull();
  });
});

describe("waiting", () => {
  it("survives a lost connection and a reload, with the same place in the queue", async () => {
    const { s, code, clients } = await started(2, 2);
    const an = await join(s, code, "An");
    await join(s, code, "Bo");
    an.drop();
    await wait(10);
    expect(clients[0].view.waiting.map((w) => w.disconnected)).toEqual([true, false]);
    const back = await s.rejoin(an);
    everyone.push(back);
    expect(back.waiting).toMatchObject({
      me: 0,
      waiting: [{ name: "An", disconnected: false }, {}],
    });
    expect(clients[0].view.waiting).toHaveLength(2);
    // A second tab takes over from the first one.
    const tab = await s.rejoin(back);
    expect(back.data).toEqual({});
    expect(tab.waiting.me).toBe(0);
    expect(await tab.send("room:sync")).toMatchObject({ ok: true });
  });

  it("survives a restart, also with the host's choice; the token then opens the new seat", async () => {
    const { s, code, clients } = await started(1, 3);
    const an = await join(s, code, "An");
    await finish(s, clients);
    await clients[0].send("room:pickBot", { waiting: 0, seat: 1 });
    const before = room(s).state;
    const next = await s.restart();
    servers.splice(servers.indexOf(s), 1, next); // the old one is behind the log now
    expect(room(next).state).toEqual(before);
    const [host, an2] = [await next.rejoin(clients[0]), await next.rejoin(an)];
    expect(an2.waiting.waiting).toMatchObject([{ name: "An", replaces: 1 }]);
    await again(host);
    expect(an2.view.seat).toBe(1);
    const third = await next.restart();
    expect((await third.rejoin(an)).view).toMatchObject({ seat: 1, phase: "playing" });
  });

  it("survives a conflict in the log, during a game and when the next one starts", async () => {
    const { s, code, clients } = await started(2, 1);
    const an = await join(s, code, "An");
    // Another server wrote these.
    const other = createFakeServer(s.store);
    const append = async (event: GameEvent) => s.store.append(room(s).gameId, log(s).length, event);
    await append({ type: "WaiterJoined", payload: { id: 1, name: "Bo", tokenHash: sha256("bo") } });
    expect(await clients[1]!.send("room:leave")).toMatchObject({ code: "CONFLICT" });
    expect(an.waiting.waiting.map((w) => w.name)).toEqual(["An", "Bo"]);
    await finish(s, clients);
    other.handlers.stopTimers();
    const state = replay(log(s));
    const { decideRestart } = await import("./game/decide");
    const start = decideRestart(state, 0);
    if (!start.ok) throw new Error(start.code);
    await append(start.events[0]!);
    expect(await clients[0].send("room:setTimer", { seconds: 60 })).toMatchObject({
      code: "CONFLICT",
    });
    expect(an.view.phase).toBe("playing");
    expect(an.view.players[an.view.seat]!.name).toBe("An");
  });

  it("the clock runs for who waits, so that a game nobody plays on still ends", async () => {
    const { s, code, clients } = await started(2);
    await join(s, code, "An");
    for (const c of clients) c.drop();
    await wait(60 * 60_000);
    expect(phase(s)).toBe("finished");
  });
});

describe("when everyone with a seat leaves", () => {
  it("the first connected waiter becomes host, bots finish, and the next game starts", async () => {
    const { s, code, clients } = await started(1, 3);
    const away = await join(s, code, "An");
    const bo = await join(s, code, "Bo");
    away.drop();
    await wait(10);
    await clients[0].send("room:leave");
    expect(s.rooms.size).toBe(1);
    expect(bo.waiting.waiting.map((w) => [w.name, w.host])).toEqual([
      ["An", false],
      ["Bo", true],
    ]);
    expect(bo.waiting.players.map((p) => p.name)).toEqual(["Bot 1", "Bot 2", "Bot 3"]);
    await finish(s, []);
    expect(await bo.send("room:setMatch", { target: 10 })).toMatchObject({ ok: true });
    expect(await bo.send("room:pickBot", { waiting: 1, seat: 1 })).toMatchObject({ ok: true });
    await again(bo);
    expect(names(bo)).toEqual(["Bo", "Bot 2", "Bot 3", "An"]);
    expect(bo.view.host).toBe(0);
  });

  it("nobody who waits is host while someone with a seat is there, even without connection", async () => {
    const { s, code, clients } = await started(2, 1);
    const an = await join(s, code, "An");
    clients[1]!.drop();
    await wait(10);
    await clients[0].send("room:leave");
    expect(an.waiting.waiting[0]!.host).toBe(false);
    expect(an.waiting.players.find((p) => p.host)!.name).toBe("P1");
  });

  it("a host who waits hands over, and the room closes with the last person", async () => {
    const { s, code, clients } = await started(1, 2);
    const [an, bo] = [await join(s, code, "An"), await join(s, code, "Bo")];
    await clients[0].send("room:leave");
    expect(await an.send("room:leave")).toMatchObject({ ok: true });
    expect(bo.waiting.waiting).toMatchObject([{ name: "Bo", host: true }]);
    const next = await s.restart();
    servers.splice(servers.indexOf(s), 1, next); // the old one is behind the log now
    expect(next.rooms.size).toBe(1);
    const back = await next.rejoin(bo);
    expect(back.waiting.waiting[0]!.host).toBe(true);
    await back.send("room:leave");
    expect(next.rooms.size).toBe(0);
    expect((await next.restart()).rooms.size).toBe(0);
  });
});

describe("coming back after leaving", () => {
  /** Two games of three with P0, P1 and An; An is `clients[2]`. */
  async function played(match = false) {
    const made = await started(3, 0, match);
    await finish(made.s, made.clients);
    const an = made.clients[2]!;
    const points = () => {
      const { players, match: m } = made.clients[0].view;
      return { score: players[2]!.score, points: m?.points?.[2] ?? 0 };
    };
    return { ...made, an, stay: made.clients.slice(0, 2), points };
  }

  it("during the same game: waits, and the points of that game are included", async () => {
    for (const match of [false, true]) {
      const { s, code, an, stay, points } = await played(match);
      const [host] = stay as [FakeClient];
      const before = points();
      await again(host);
      await an.send("room:leave");
      const back = await join(s, code, "An", an.seatToken);
      expect(back.seatToken).not.toBe(an.seatToken);
      expect(host.of("player:joined").at(-1)).toEqual({ name: "An", back: true });
      expect(back.waiting.waiting).toMatchObject([{ ...before, back: true }]);
      await finish(s, stay);
      const after = points();
      // Placed last: nothing in a match, 3 less on the scoreboard of the room.
      expect(after).toEqual(match ? before : { ...before, score: before.score - 3 });
      expect(host.view.waiting).toMatchObject([after]);
      await again(host);
      expect(names(host)).toEqual(["P0", "P1", "An"]);
      expect(points()).toEqual(after);
      expect(host.view.host).toBe(0);
    }
  });

  it("after that game ended, and after two more games", async () => {
    for (const games of [0, 2]) {
      const { s, code, an, stay, points } = await played();
      const [host] = stay as [FakeClient];
      await again(host);
      await an.send("room:leave");
      await finish(s, stay);
      const mine = points();
      for (let i = 0; i < games; i++) {
        await again(host);
        await finish(s, stay);
      }
      const back = await join(s, code, "Ann", an.seatToken);
      expect(back.waiting.waiting).toMatchObject([{ ...mine, name: "Ann", back: true }]);
      await again(host);
      expect(host.view.players[2]).toMatchObject({ name: "Ann", score: mine.score });
    }
  });

  it("in a match: the points are back, but not in a new match", async () => {
    for (const change of ["none", "set", "won"] as const) {
      const { s, code, an, stay, points } = await played(true);
      const [host] = stay as [FakeClient];
      const mine = points();
      expect(room(s).state.match!.points!.reduce((a, b) => a + b)).toBe(5);
      await an.send("room:leave");
      if (change === "set") {
        await host.send("room:setMatch", { target: null });
        await host.send("room:setMatch", { target: 10 });
      }
      if (change === "won") {
        while (host.view.match!.winner === null) {
          await again(host);
          await finish(s, stay);
        }
        await again(host);
      }
      const back = await join(s, code, "An", an.seatToken);
      const points2 = change === "none" ? mine.points : 0;
      expect(back.waiting.waiting).toMatchObject([{ points: points2, score: mine.score }]);
      if (change === "won") await finish(s, stay);
      await again(host);
      expect(points().points).toBe(points2);
    }
  });

  it("gets back 0 after a win only with the next match, also when already waiting", async () => {
    const { s, code, an, stay } = await played(true);
    const [host] = stay as [FakeClient];
    await an.send("room:leave");
    const back = await join(s, code, "An", an.seatToken);
    await host.send("room:setMatch", { target: null });
    await host.send("room:setMatch", { target: 10 });
    expect(back.waiting.waiting).toMatchObject([{ points: 0 }]);
  });

  it("leaving and coming back while waiting keeps the points, also twice in one game", async () => {
    const { s, code, an, stay, points } = await played();
    const [host] = stay as [FakeClient];
    await again(host);
    await an.send("room:leave");
    const second = await join(s, code, "An", an.seatToken);
    await second.send("room:leave");
    const third = await join(s, code, "An", second.seatToken);
    await finish(s, stay);
    expect(third.waiting.waiting).toMatchObject([points()]);
    expect(room(s).state.former).toEqual([]);
  });

  it("from the lobby, and a full room stays full", async () => {
    const { s, code, clients } = await lobby(4);
    const an = clients[3]!;
    await an.send("room:leave");
    const bo = await join(s, code, "Bo");
    expect((await join(s, code, "An", an.seatToken)).answer).toMatchObject({ code: "ROOM_FULL" });
    await bo.send("room:leave");
    const back = await join(s, code, "An", an.seatToken);
    expect(back.answer).toMatchObject({ ok: true, seat: 3 });
    expect(log(s).at(-1)).toMatchObject({ payload: { restores: sha256(an.seatToken) } });
  });

  it("the host who left is not host again", async () => {
    const { s, code, clients } = await started(2);
    await clients[0].send("room:leave");
    const back = await join(s, code, "P0", clients[0].seatToken);
    expect(back.waiting.waiting).toMatchObject([{ host: false, back: true }]);
    await again(clients[1]!);
    expect(clients[1]!.view.players[clients[1]!.view.host]!.name).toBe("P1");
  });

  it("a wrong, unknown or missing token joins with 0 points, and so does the same name", async () => {
    for (const token of [undefined, "", "nope", "a".repeat(64)]) {
      const { s, code, an } = await played();
      await an.send("room:leave");
      const back = await join(s, code, "P2", token);
      expect(back.answer).toMatchObject({ ok: true });
      expect(back.waiting.waiting).toMatchObject([{ score: 0, points: 0, back: false }]);
      expect(room(s).state.former).toHaveLength(1);
    }
  });

  it("the same token twice: one person, the newest connection has the place", async () => {
    const { s, code, an, stay, points } = await played();
    const [host] = stay as [FakeClient];
    const mine = points();
    await an.send("room:leave");
    const first = await join(s, code, "An", an.seatToken);
    const second = await join(s, code, "An", an.seatToken);
    expect(second.answer).toMatchObject({ ok: true });
    expect(second.seatToken).not.toBe(first.seatToken);
    expect(host.view.waiting).toMatchObject([{ ...mine, disconnected: false }]);
    expect(host.of("player:joined")).toHaveLength(1);
    expect(first.data).toEqual({});
    expect(await s.rejoin(first)).toMatchObject({ data: {} });

    await again(host);
    const third = await join(s, code, "An", an.seatToken); // now they have a seat
    expect(third.answer).toMatchObject({ ok: true, seat: 2 });
    expect(third.view.hand).toHaveLength(13);
    expect(second.data).toEqual({});
    expect(names(host)).toEqual(["P0", "P1", "An"]);

    await third.send("room:leave");
    const stale = await join(s, code, "An", an.seatToken);
    expect(stale.waiting.waiting).toMatchObject([{ score: 0, back: false }]);
  });

  it("after a server restart, when they left before it", async () => {
    const { s, code, an, stay, points } = await played();
    await again(stay[0]!);
    await an.send("room:leave");
    const next = await s.restart();
    servers.splice(servers.indexOf(s), 1, next); // the old one is behind the log now
    const here = [await next.rejoin(stay[0]!), await next.rejoin(stay[1]!)];
    const back = await join(next, code, "An", an.seatToken);
    expect(back.waiting.waiting).toMatchObject([{ back: true }]);
    await finish(next, here);
    const { score } = here[0]!.view.players[2]!;
    expect(back.waiting.waiting).toMatchObject([{ score }]);
    expect(points().score - 3).toBe(score);
  });
});
