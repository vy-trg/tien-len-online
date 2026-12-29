import { cardValue } from "@tien-len/rules";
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

async function started(humans: number, bots = 0, match = false) {
  const s = createFakeServer();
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
  it("gives seat, hand and turn to a medium bot, which moves by itself", async () => {
    const { s, clients } = await started(3);
    const leaver = onTurn(clients);
    const others = clients.filter((c) => c !== leaver);
    const { seat, hand } = leaver.view;
    expect(await leaver.send("room:leave")).toMatchObject({ ok: true });

    const { view } = others[0]!;
    expect(view.players[seat]).toMatchObject({
      name: "Bot 1",
      bot: true,
      difficulty: "medium",
      left: false,
      cardCount: 13,
      score: 0,
    });
    expect(room(s).state.game!.hands[seat]).toEqual(hand);
    expect(view.whoseTurn).toBe(seat);
    expect(view.clock).toBeNull();
    expect(view.disconnected).toEqual([]);

    await wait(700);
    expect(log(s).at(-1)).toMatchObject({ type: "Played", payload: { seat } });
    await playOn(others);
    expect(others[0]!.view.phase).toBe("finished");
    expect(replay(log(s))).toEqual(room(s).state);
  });

  it("tells the others who left and which bot plays on, and shows them no hidden card", async () => {
    const { s, clients } = await started(3);
    const [host, , leaver] = clients as [FakeClient, FakeClient, FakeClient];
    const seen = host.received.length;
    await leaver.send("room:leave");
    expect(host.of("player:left")).toEqual([{ name: "P2", bot: "Bot 1" }]);
    expect(leaver.of("player:left")).toEqual([]);
    const sent = JSON.stringify(host.received.slice(seen));
    const mine = new Set(host.view.hand.map(cardValue));
    for (const c of room(s).state.game!.hands.flat()) {
      if (!mine.has(cardValue(c))) expect(sent).not.toContain(JSON.stringify(c));
    }
  });

  it("ends the old seat token, and the leaver can open another room", async () => {
    const { s, clients } = await started(2);
    const leaver = clients[1]!;
    await leaver.send("room:leave");
    expect(await leaver.send("game:pass")).toMatchObject({ code: "NOT_IN_ROOM" });
    const back = s.open();
    expect(
      await back.send("room:rejoin", { code: leaver.code, seatToken: leaver.seatToken }),
    ).toMatchObject({ ok: false, code: "INVALID_TOKEN" });
    expect(await leaver.send("room:create", { name: "New" })).toMatchObject({ ok: true });
  });

  it("a move of the leaver that is still in the queue does not play the bot's cards", async () => {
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

  it("starts the bot at 0 points, on the scoreboard and in a match", async () => {
    for (const match of [false, true]) {
      const { s, clients } = await started(2, 0, match);
      await playOn(clients);
      await clients[0]!.send("game:again");
      const winner = bySeat(clients, room(s).state.game!.whoseTurn);
      const other = clients.find((c) => c !== winner)!;
      const points = () =>
        match ? other.view.match!.points! : other.view.players.map((p) => p.score);
      const { seat } = winner.view;
      const before = [...points()];
      expect(before[seat]).toBe(3);
      await winner.send("room:leave");
      expect(points()[seat]).toBe(0);
      expect(points()[other.view.seat]).toBe(before[other.view.seat]);
      expect(replay(log(s))).toEqual(room(s).state);
    }
  });

  it("numbers a second bot after the first", async () => {
    const { clients } = await started(3, 1);
    await clients[1]!.send("room:leave");
    await clients[2]!.send("room:leave");
    expect(clients[0]!.view.players.map((p) => p.name)).toEqual(["P0", "Bot 2", "Bot 3", "Bot 1"]);
  });
});

describe("leaving after the last card", () => {
  it.each([false, true])(
    "keeps the place and name in this game; a bot joins at the next one (match: %s)",
    async (match) => {
      const { s, out, others } = await oneIsOut(match);
      const [first] = others as [FakeClient];
      const { seat } = out.view;
      await out.send("room:leave");
      expect(first.of("player:left")).toEqual([{ name: `P${seat}`, bot: null }]);
      expect(first.view.players[seat]).toMatchObject({ name: `P${seat}`, bot: false, left: true });
      expect(first.view.disconnected).toEqual([]);
      await playOn(others);
      expect(first.view.phase).toBe("finished");
      expect(first.view.finishOrder[0]).toBe(seat);
      const points = () =>
        match ? first.view.match!.points![seat] : first.view.players[seat]!.score;
      expect(first.view.players[seat]).toMatchObject({ name: `P${seat}`, left: true });
      expect(points()).toBe(3);

      const host = bySeat(others, first.view.host);
      expect(await host.send("game:again")).toMatchObject({ ok: true });
      expect(first.view.players[seat]).toMatchObject({ bot: true, name: "Bot 1", left: false });
      expect(points()).toBe(0);
      expect(replay(log(s))).toEqual(room(s).state);
    },
  );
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
    const { s, clients } = await started(2, 1);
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
    const { s, clients } = await started(2);
    const mover = onTurn(clients);
    const leaver = clients.find((c) => c !== mover)!;
    mover.drop();
    await wait(0);
    await leaver.send("room:leave");
    expect(room(s).clock?.startedAt).toBeNull();
  });

  it("ends the leaver's pause, and the game goes on", async () => {
    const { s, clients } = await started(3);
    const leaver = onTurn(clients);
    const other = clients.find((c) => c !== leaver)!;
    await leaver.send("game:pause");
    expect(other.view.pause).not.toBeNull();
    expect(await leaver.send("room:leave")).toMatchObject({ ok: true });
    expect(other.view.pause).toBeNull();
    await wait(700);
    expect(log(s).at(-1)?.type).toBe("Played");
  });

  it("keeps someone else's pause; the new bot waits for it", async () => {
    const { s, clients } = await started(3);
    const leaver = onTurn(clients);
    const other = clients.find((c) => c !== leaver)!;
    await other.send("game:pause");
    await leaver.send("room:leave");
    expect(other.view.pause).toMatchObject({ seat: other.view.seat });
    await wait(5 * SECOND);
    expect(log(s).at(-1)?.type).toBe("PlayerJoined");
    await other.send("game:resume");
    await wait(700);
    expect(log(s).at(-1)?.type).toBe("Played");
  });

  it.each(["leave", "time"])(
    "counts one move when time runs out just as they go (%s first)",
    async (first) => {
      const { s, clients } = await started(3);
      const leaver = onTurn(clients);
      const { seat } = leaver.view;
      const moves = () => log(s).filter((e) => e.type === "Played" && e.payload.seat === seat);
      let open = () => undefined as void;
      s.store.gate = new Promise((resolve) => (open = resolve));
      // The database is slow, so whichever comes second waits in the room queue.
      if (first === "time") await wait(31 * SECOND);
      else await wait(31 * SECOND - 1);
      const leaving = leaver.send("room:leave");
      await wait(10);
      open();
      s.store.gate = undefined;
      expect(await leaving).toMatchObject({ ok: true });
      await wait(0);
      expect(moves()).toHaveLength(first === "time" ? 1 : 0);
      await wait(700);
      expect(moves()).toHaveLength(1);
      expect(replay(log(s))).toEqual(room(s).state);
    },
  );

  it("survives a restart, with the bot in the seat and the turn number unchanged", async () => {
    const { s, clients } = await started(3);
    const mover = onTurn(clients);
    const leaver = clients.find((c) => c !== mover)!;
    const { seat } = leaver.view;
    await leaver.send("room:leave");
    const { turn } = mover.view;
    const next = await s.restart();
    const back = await next.rejoin(mover);
    expect(back.view.players[seat]).toMatchObject({ bot: true, difficulty: "medium" });
    expect(back.view.turn).toBe(turn);
    const old = await next.rejoin(leaver);
    expect(old.view).toBeUndefined();
  });
});
