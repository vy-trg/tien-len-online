import { isGameOver } from "@tien-len/rules";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replay, type GameEvent } from "./game/events";
import { createFakeServer, move, type FakeClient, type FakeServer } from "./testing/fakeRoom";

const SECOND = 1000;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const log = (s: FakeServer): GameEvent[] => [...s.store.logs.values()][0]!.events;
const room = (s: FakeServer) => s.rooms.all()[0]!;
const bySeat = (clients: FakeClient[], seat: number | null) =>
  clients.find((c) => c.view.seat === seat)!;
const onTurn = (clients: FakeClient[]) => bySeat(clients, clients[0]!.view.whoseTurn);

async function started(humans: number, bots = 0, match = false, seed?: number) {
  const s = createFakeServer(undefined, seed);
  const clients = await s.lobby(humans, bots);
  if (match) await clients[0]!.send("room:setMatch", { target: 10 });
  expect(await clients[0]!.send("game:start")).toMatchObject({ ok: true });
  return { s, clients };
}

/** Plays with the people still here until `done` says so or the game is over. */
async function playOn(clients: FakeClient[], done = () => false) {
  const [first] = clients as [FakeClient];
  for (let i = 0; i < 500 && first.view.phase === "playing" && !done(); i++) {
    const mover = onTurn(clients);
    if (mover) await move(mover);
    await wait(mover ? 200 : 700);
  }
}

/** A game in which one person is out of cards and the others play on. */
async function oneIsOut(match = false) {
  const { s, clients } = await started(3, 0, match);
  await playOn(clients, () => clients[0]!.view.finishOrder.length === 1);
  const out = bySeat(clients, clients[0]!.view.finishOrder[0]!);
  const others = clients.filter((c) => c !== out);
  expect(others[0]!.view.phase).toBe("playing");
  return { s, out, others };
}

describe("leaving with cards in hand", () => {
  it("puts the player out of the game at once; the next one moves and the others finish", async () => {
    const { s, clients } = await started(4);
    const leaver = onTurn(clients);
    const others = clients.filter((c) => c !== leaver);
    const { seat } = leaver.view;
    expect(await leaver.send("room:leave")).toMatchObject({ ok: true });

    const { view } = others[0]!;
    expect(view.players[seat]).toMatchObject({ name: `P${seat}`, bot: false, left: true });
    expect(view.whoseTurn).not.toBe(seat);
    const next = onTurn(others);
    expect(next.view.requiredCard).toEqual(room(s).state.game!.requiredCard);
    expect(next.view.clock).toEqual({ remainingMs: 30 * SECOND, totalMs: 30 * SECOND });
    expect(view.disconnected).toEqual([]);
    await playOn(others);
    expect(view.phase).toBe("playing");
    expect(others[0]!.view.phase).toBe("finished");
    expect(others[0]!.view.finishOrder[3]).toBe(seat);
    expect(replay(log(s))).toEqual(room(s).state);
  });

  it("tells the others who left, and never sends the cards or how many there were", async () => {
    const { s, clients } = await started(3);
    const [host, , leaver] = clients as [FakeClient, FakeClient, FakeClient];
    await playOn(clients, () => leaver.view.hand.length < 13);
    const { hand } = leaver.view;
    const seen = host.received.length;
    await leaver.send("room:leave");
    expect(host.of("player:left")).toEqual([{ name: "P2" }]);
    expect(leaver.of("player:left")).toEqual([]);
    expect(host.view.players[2]!.cardCount).toBe(0);
    await playOn(clients.slice(0, 2));
    expect(host.view.phase).toBe("finished");
    expect(host.view.players[2]).toMatchObject({ left: true, cardCount: 0 });
    const sent = JSON.stringify(host.received.slice(seen));
    for (const c of hand) expect(sent).not.toContain(JSON.stringify(c));
    expect(room(s).state.game!.hands[2]).toEqual(hand);
  });

  it("ends the old seat token, and the leaver can open another room", async () => {
    const { s, clients } = await started(3);
    const leaver = clients[1]!;
    await leaver.send("room:leave");
    expect(await leaver.send("game:pass")).toMatchObject({ code: "NOT_IN_ROOM" });
    const back = s.open();
    expect(
      await back.send("room:rejoin", { code: leaver.code, seatToken: leaver.seatToken }),
    ).toMatchObject({ ok: false, code: "INVALID_TOKEN" });
    expect(await leaver.send("room:create", { name: "New" })).toMatchObject({ ok: true });
  });

  it("a move of the leaver that is still in the queue does nothing", async () => {
    const { s, clients } = await started(3);
    const leaver = onTurn(clients);
    const { requiredCard, seat } = leaver.view;
    const leaving = leaver.send("room:leave");
    const late = leaver.send("game:play", { cards: [requiredCard] });
    expect(await leaving).toMatchObject({ ok: true });
    expect(await late).toMatchObject({ ok: false, code: "NOT_IN_ROOM" });
    expect(room(s).state.game!.hands[seat]).toHaveLength(13);
  });

  it("does not give the player on turn more time, nor refuse the move they are making", async () => {
    const { clients } = await started(3);
    const mover = onTurn(clients);
    const leaver = clients.find((c) => c !== mover)!;
    await wait(12 * SECOND);
    const { turn } = mover.view;
    await leaver.send("room:leave");
    expect(mover.view.clock).toEqual({ remainingMs: 18 * SECOND, totalMs: 30 * SECOND });
    expect(await mover.send("game:play", { cards: [mover.view.requiredCard], turn })).toMatchObject(
      { ok: true },
    );
  });

  it("makes a new turn when the leaver was on turn", async () => {
    const { clients } = await started(3);
    const leaver = onTurn(clients);
    const others = clients.filter((c) => c !== leaver);
    const { turn } = leaver.view;
    await wait(12 * SECOND);
    await leaver.send("room:leave");
    const next = onTurn(others);
    expect(next.view.turn).not.toBe(turn);
    expect(await next.send("game:play", { cards: [next.view.requiredCard], turn })).toMatchObject({
      code: "TURN_OVER",
    });
    expect(await move(next)).toMatchObject({ ok: true });
  });

  it("with two players, the one who stays wins at once", async () => {
    for (const match of [false, true]) {
      const { s, clients } = await started(2, 0, match);
      const [host, leaver] = clients as [FakeClient, FakeClient];
      await leaver.send("room:leave");
      expect(host.view).toMatchObject({ phase: "finished", finishOrder: [0, 1], pause: null });
      expect(match ? host.view.match!.points![0] : host.view.players[0]!.score).toBe(3);
      expect(log(s).at(-1)).toEqual({ type: "GameFinished", payload: { finishOrder: [0, 1] } });
      expect(vi.getTimerCount()).toBe(0);
      expect(replay(log(s))).toEqual(room(s).state);
    }
  });
});

describe("leaving after the last card", () => {
  it("keeps the place and name in this game; the next game is without them", async () => {
    const { s, out, others } = await oneIsOut();
    const [first] = others as [FakeClient];
    const { seat } = out.view;
    await out.send("room:leave");
    expect(first.of("player:left")).toEqual([{ name: `P${seat}` }]);
    expect(first.view.players[seat]).toMatchObject({ name: `P${seat}`, left: true });
    await playOn(others);
    expect(first.view.finishOrder[0]).toBe(seat);
    expect(first.view.players[seat]).toMatchObject({ name: `P${seat}`, left: true, score: 3 });

    const second = first.view.players[first.view.finishOrder[1]!]!.name;
    expect(await bySeat(others, first.view.host).send("game:again")).toMatchObject({ ok: true });
    expect(first.view.players.map((p) => p.name)).toEqual(
      ["P0", "P1", "P2"].filter((name) => name !== `P${seat}`),
    );
    expect(first.view.players[first.view.whoseTurn!]!.name).toBe(second);
    expect(others.map((c) => c.view.seat)).toEqual([0, 1]);
    expect(replay(log(s))).toEqual(room(s).state);
  });
});

describe("the next game", () => {
  it("has fewer players, everyone keeps their points, and seats and moves still match", async () => {
    for (const match of [false, true]) {
      const { s, clients } = await started(4, 0, match);
      const [host, a, b, c] = clients as [FakeClient, FakeClient, FakeClient, FakeClient];
      await playOn(clients);
      const points = (x: FakeClient, seat: number) =>
        match ? x.view.match!.points![seat]! : x.view.players[seat]!.score;
      const [forA, forC] = [points(a, 1), points(a, 3)];
      await host.send("room:leave");
      await b.send("room:leave");
      expect(a.view.host).toBe(1);
      expect(await c.send("game:again")).toMatchObject({ code: "NOT_HOST" });
      expect(await a.send("game:again")).toMatchObject({ ok: true });
      expect([a.view.seat, c.view.seat, a.view.host]).toEqual([0, 1, 0]);
      expect(a.view.players.map((p) => p.name)).toEqual(["P1", "P3"]);
      expect([points(a, 0), points(a, 1)]).toEqual([forA, forC]);
      await playOn([a, c]);
      expect(a.view.phase).toBe("finished");
      const won = a.view.finishOrder[0]!;
      expect(points(a, won)).toBe((won === 0 ? forA : forC) + 3);

      const next = await s.restart();
      const back = await next.rejoin(c);
      expect(back.view.seat).toBe(1);
      expect(replay(log(next))).toEqual(room(next).state);
    }
  });

  it("needs a second player: the host adds a bot, which starts at 0 and keeps no old name", async () => {
    const { s, clients } = await started(2);
    const [host, leaver] = clients as [FakeClient, FakeClient];
    await leaver.send("room:leave");
    expect(await host.send("game:again")).toMatchObject({ code: "NOT_ENOUGH_PLAYERS" });
    expect(await host.send("room:addBot", { difficulty: "hard" })).toMatchObject({ ok: true });
    expect(host.view.players.map((p) => [p.name, p.left, p.score])).toEqual([
      ["P0", false, 3],
      ["P1", true, -3],
      ["Bot 1", false, 0],
    ]);
    expect(host.view.finishOrder).toEqual([0, 1]);
    const next = await s.restart();
    const back = await next.rejoin(host);
    expect(await back.send("game:again")).toMatchObject({ ok: true });
    expect(back.view.players.map((p) => [p.name, p.difficulty, p.score])).toEqual([
      ["P0", null, 3],
      ["Bot 1", "hard", 0],
    ]);
    await playOn([back]);
    expect(back.view.phase).toBe("finished");
    expect(replay(log(next))).toEqual(room(next).state);
  });

  it("does not wait for a bot whose turn was cut off by the end of the game", async () => {
    let checked = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { s, clients } = await started(2, 1, false, seed);
      const { view: first } = clients[0]!;
      const botWithOne = () => {
        const { finishOrder, whoseTurn } = clients[0]!.view;
        return whoseTurn === 2 && finishOrder.length === 1 && finishOrder[0] !== 2;
      };
      await playOn(clients, botWithOne);
      if (!botWithOne()) continue;
      const stayer = bySeat(clients, clients[0]!.view.finishOrder[0]!);
      const leaver = clients.find((c) => c !== stayer)!;
      await leaver.send("room:leave");
      expect(stayer.view).toMatchObject({ phase: "finished", gameId: first.gameId });
      // The bot's timer from the last game is still short of its end.
      expect(await stayer.send("game:again")).toMatchObject({ ok: true });
      await playOn([stayer]);
      expect(stayer.view.phase).toBe("finished");
      s.handlers.stopTimers();
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("the room after someone left mid-game", () => {
  it("moves the host to the lowest-numbered connected person", async () => {
    const { clients } = await started(4);
    const [host, away, next, last] = clients as [FakeClient, FakeClient, FakeClient, FakeClient];
    away.drop();
    await wait(0);
    await host.send("room:leave");
    expect([next.view.host, last.view.host]).toEqual([2, 2]);
  });

  it("closes when the last person leaves, and nothing runs on", async () => {
    const { s, clients } = await started(2, 2);
    await clients[0]!.send("room:leave");
    expect(s.rooms.size).toBe(1);
    expect(await clients[1]!.send("room:leave")).toMatchObject({ ok: true });
    expect(s.rooms.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    const next = await s.restart();
    expect(next.rooms.size).toBe(0);
    expect(log(next).at(-1)?.type).toBe("GameAbandoned");
  });

  it("stops the clock if the people who stay are all disconnected", async () => {
    const { s, clients } = await started(3);
    const mover = onTurn(clients);
    const [other, leaver] = clients.filter((c) => c !== mover) as [FakeClient, FakeClient];
    mover.drop();
    other.drop();
    await wait(0);
    await leaver.send("room:leave");
    expect(room(s).clock?.startedAt).toBeNull();
  });

  it("ends the leaver's pause, and the game goes on", async () => {
    const { clients } = await started(3);
    const leaver = onTurn(clients);
    const others = clients.filter((c) => c !== leaver);
    await leaver.send("game:pause");
    expect(others[0]!.view.pause).not.toBeNull();
    expect(await leaver.send("room:leave")).toMatchObject({ ok: true });
    expect(others[0]!.view.pause).toBeNull();
    expect(await move(onTurn(others))).toMatchObject({ ok: true });
  });

  it("keeps someone else's pause, unless the game is over", async () => {
    const { clients } = await started(3);
    const [host, a, b] = clients as [FakeClient, FakeClient, FakeClient];
    await host.send("game:pause");
    await a.send("room:leave");
    expect(host.view.pause).toMatchObject({ seat: 0 });
    await b.send("room:leave");
    expect(host.view).toMatchObject({ phase: "finished", pause: null });
    await host.send("room:addBot", { difficulty: "easy" });
    expect(await host.send("game:again")).toMatchObject({ ok: true });
    await playOn([host]);
    expect(host.view.phase).toBe("finished");
  });

  it.each(["leave", "time"])(
    "makes no wrong move when time runs out just as they go (%s first)",
    async (first) => {
      const { s, clients } = await started(3);
      const leaver = onTurn(clients);
      const moves = () => log(s).filter((e) => e.type === "Played");
      let open = () => undefined as void;
      s.store.gate = new Promise((resolve) => (open = resolve));
      // The database is slow, so whichever comes second waits in the room queue.
      await wait(31 * SECOND - (first === "time" ? 0 : 1));
      const leaving = leaver.send("room:leave");
      await wait(10);
      open();
      s.store.gate = undefined;
      expect(await leaving).toMatchObject({ ok: true });
      await wait(0);
      expect(moves()).toHaveLength(first === "time" ? 1 : 0);
      expect(isGameOver(room(s).state.game!)).toBe(false);
      expect(room(s).clock!.leftMs).toBe(30 * SECOND);
      expect(replay(log(s))).toEqual(room(s).state);
    },
  );

  it.each([true, false])(
    "survives a restart with the same turn number (on turn: %s)",
    async (on) => {
      const { s, clients } = await started(3);
      const mover = onTurn(clients);
      const leaver = on ? mover : clients.find((c) => c !== mover)!;
      const stayer = clients.find((c) => c !== leaver)!;
      const { seat } = leaver.view;
      await leaver.send("room:leave");
      const { turn, whoseTurn } = stayer.view;
      const next = await s.restart();
      const back = await next.rejoin(stayer);
      expect(back.view).toMatchObject({ turn, whoseTurn });
      expect(back.view.players[seat]).toMatchObject({ left: true, cardCount: 0 });
      expect((await next.rejoin(leaver)).view).toBeUndefined();
    },
  );
});
