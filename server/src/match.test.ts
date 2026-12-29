import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replay } from "./game/events";
import { createFakeServer, move, type FakeClient, type FakeServer } from "./testing/fakeRoom";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const PLACES: Record<number, number[]> = { 2: [3, 0], 3: [3, 2, 0], 4: [3, 2, 1, 0] };

/** Plays the running game to its end: humans at once, bots when their timer fires. */
async function playGame(clients: FakeClient[]) {
  const [first] = clients as [FakeClient];
  for (let i = 0; i < 500 && first.view.phase === "playing"; i++) {
    const mover = clients.find((c) => c.view.seat === first.view.whoseTurn);
    if (mover) await move(mover);
    await vi.advanceTimersByTimeAsync(mover ? 200 : 700);
  }
  expect(first.view.phase).toBe("finished");
}

async function matchRoom(humans: number, bots = 0) {
  const s = createFakeServer();
  const clients = await s.lobby(humans, bots);
  expect(await clients[0]!.send("room:setMatch", { target: 10 })).toMatchObject({ ok: true });
  return { s, clients };
}

const logOf = (s: FakeServer) => [...s.store.logs.values()][0]!.events;

describe("room:setMatch", () => {
  it("is off by default; everyone sees the host change it", async () => {
    const s = createFakeServer();
    const [host, guest] = (await s.lobby(2)) as [FakeClient, FakeClient];
    expect(guest.view.match).toBeNull();
    expect(await host.send("room:setMatch", { target: 10 })).toMatchObject({ ok: true });
    expect(guest.view.match).toMatchObject({ target: 10, points: null });
    expect(await guest.send("room:setMatch", { target: null })).toMatchObject({ code: "NOT_HOST" });
    for (const target of [0, 11, "10", undefined]) {
      expect(await host.send("room:setMatch", { target })).toMatchObject({
        code: "INVALID_PAYLOAD",
      });
    }
    expect(await host.send("room:setMatch", { target: null })).toMatchObject({ ok: true });
    expect(guest.view.match).toBeNull();
  });

  it("cannot change during a game, and can be switched off between games", async () => {
    const { clients } = await matchRoom(2);
    const [host, guest] = clients as [FakeClient, FakeClient];
    await host.send("game:start");
    expect(await host.send("room:setMatch", { target: null })).toMatchObject({
      code: "GAME_ALREADY_STARTED",
    });
    await playGame(clients);
    expect(guest.view.match?.points).not.toBeNull();
    expect(guest.view.players.map((p) => p.score)).toEqual([0, 0]);
    await host.send("room:setMatch", { target: null });
    expect(guest.view.match).toBeNull();
    await host.send("game:again");
    await playGame(clients);
    expect(guest.view.players.map((p) => p.score).sort()).toEqual([-3, 3]);
  });
});

describe("whole matches", () => {
  it.each([
    [2, 0],
    [3, 0],
    [4, 0],
    [1, 3],
  ])("%i humans and %i bots: points, winner, restarts and the next match", async (humans, bots) => {
    let { s, clients } = await matchRoom(humans, bots);
    const n = humans + bots;
    const expected = Array<number>(n).fill(0);
    await clients[0]!.send("game:start");
    for (let game = 1; ; game++) {
      expect(clients[0]!.view.match).toMatchObject({ points: expected, winner: null });
      await playGame(clients);
      const { finishOrder, match } = clients[0]!.view;
      finishOrder.forEach((seat, place) => (expected[seat]! += PLACES[n]![place]!));
      const top = Math.max(...expected);
      const leaders = expected.flatMap((p, seat) => (p === top ? [seat] : []));
      const winner = top >= 10 && leaders.length === 1 ? leaders[0] : null;
      expect(match).toMatchObject({ points: expected, winner });

      // A new process between games knows the same match.
      s = await s.restart();
      clients = await Promise.all(clients.map((c) => s.rejoin(c)));
      expect(clients[0]!.view.match).toEqual(match);

      expect(await clients[0]!.send("game:again")).toMatchObject({ ok: true });
      expect(clients[0]!.view.whoseTurn).toBe(finishOrder[0]);
      if (winner !== null) break;
      expect(game).toBeLessThan(30);
    }
    expect(clients[0]!.view.match).toMatchObject({ points: Array(n).fill(0), winner: null });
    expect(clients[0]!.view.players.every((p) => p.score === 0)).toBe(true);
    expect(replay(logOf(s))).toEqual(s.rooms.all()[0]!.state);
  });
});

describe("leaving between the games of a match", () => {
  it("keeps the others' points and starts a new bot at 0", async () => {
    const { clients } = await matchRoom(3);
    const [host, guest, leaver] = clients as [FakeClient, FakeClient, FakeClient];
    await host.send("game:start");
    await playGame(clients);
    const before = host.view.match!.points!;
    await leaver.send("room:leave");
    expect(host.view.match!.points).toEqual(before);
    await host.send("room:addBot", { difficulty: "medium" });
    expect(host.view.match!.points).toEqual(before);
    await host.send("game:again");
    expect(guest.view.match!.points).toEqual([before[0], before[1], 0]);
    expect(guest.view.players[2]).toMatchObject({ bot: true });
  });
});
