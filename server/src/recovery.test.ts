import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { replay, type GameEvent } from "./game/events";
import { resetTables } from "./testing/db";
import {
  createHarness,
  emit,
  last,
  lasting,
  playUntil,
  waitFor,
  type Client,
} from "./testing/harness";
import { seededRandomInt } from "./testing/prng";

const h = createHarness({ rand: seededRandomInt(77), botDelayMs: () => 5 });
beforeAll(() => h.start());
beforeEach(() => resetTables(h.pool));
afterEach(async () => {
  await h.closeSockets();
  vi.restoreAllMocks();
});
afterAll(() => h.stop());

/** Two humans (seats 0, 1) and two bots, still in the lobby. */
async function humansAndBots(): Promise<[Client, Client]> {
  const [a, b] = (await h.lobbyOf(2)) as [Client, Client];
  for (let i = 0; i < 2; i++) await emit(a.socket, "room:addBot", { difficulty: "easy" });
  await waitFor(() => [a, b].every((c) => last(c).players.length === 4), "bots");
  return [a, b];
}

async function rejoinBoth(a: Client, b: Client) {
  const a2 = await h.rejoin(a.code, a.seatToken);
  expect(a2.res).toMatchObject({ ok: true, seat: a.seat });
  await waitFor(() => a2.states.length > 0, "first state");
  expect(a2.states[0]!.disconnected).toEqual([b.seat]);
  const b2 = await h.rejoin(b.code, b.seatToken);
  expect(b2.res).toMatchObject({ ok: true, seat: b.seat });
  await waitFor(() => [a2, b2].every((c) => last(c)?.disconnected.length === 0), "both back");
  return [a2, b2] as const;
}

const backdate = (gameId: string, minutes: number) =>
  h.pool.query(
    "UPDATE game_events SET created_at = now() - make_interval(mins => $2) WHERE game_id = $1",
    [gameId, minutes],
  );
const status = async (gameId: string) =>
  (await h.pool.query("SELECT status FROM games WHERE id = $1", [gameId])).rows[0].status;
const types = async (gameId: string) => (await h.store.load(gameId)).map((e) => e.type);

describe("restart recovery", () => {
  it("brings back a half-played second game exactly, and it can be finished", async () => {
    const [a, b] = await humansAndBots();
    await emit(a.socket, "game:start");
    await playUntil([a, b], () => [a, b].every((c) => last(c).phase === "finished"));
    expect(await emit(a.socket, "room:setTimer", { seconds: 60 })).toMatchObject({ ok: true });
    await emit(a.socket, "game:again");
    // Stop on a human's turn, so no bot can move between the snapshot and the restart.
    await playUntil([a, b], () => {
      const [va, vb] = [last(a), last(b)];
      const ready = va.phase === "playing" && va.table !== null && va.passed.length > 0;
      return ready && va.whoseTurn === vb.whoseTurn && (va.whoseTurn ?? 9) < 2;
    });
    const before = [lasting(a), lasting(b)];
    expect(before[0]!.players.some((p) => p.score !== 0)).toBe(true);
    const oldRoom = h.app.rooms.get(a.code)!;

    await h.restart();

    const room = h.app.rooms.get(a.code)!;
    expect(room).not.toBe(oldRoom);
    expect(room.sockets.size).toBe(0);
    expect(room.state).toEqual(oldRoom.state);
    expect(room.nextSeq).toBe(oldRoom.nextSeq);

    const [a2, b2] = await rejoinBoth(a, b);
    // Hands, table, turn, scores, passed seats and everything else the players can see.
    expect([lasting(a2), lasting(b2)]).toEqual(before);
    // The turn starts over, with the time the host chose.
    expect(last(a2)).toMatchObject({ turnSeconds: 60, clock: { totalMs: 60_000 } });
    expect(last(a2).clock!.remainingMs).toBeGreaterThan(55_000);

    await playUntil([a2, b2], () => [a2, b2].every((c) => last(c).phase === "finished"));
    expect(new Set(last(a2).finishOrder).size).toBe(4);
    expect(replay(await h.store.load(room.gameId))).toEqual(room.state);
  }, 45_000);

  it("keeps the points of a match, between games and during one", async () => {
    const [a, b] = await humansAndBots();
    await emit(a.socket, "room:setMatch", { target: 10 });
    await emit(a.socket, "game:start");
    await playUntil([a, b], () => [a, b].every((c) => last(c).phase === "finished"));
    const { match } = last(a);
    expect([...match!.points!].sort()).toEqual([0, 1, 2, 3]);

    await h.restart();
    const [a2, b2] = await rejoinBoth(a, b);
    expect(last(b2).match).toEqual(match);
    await emit(a2.socket, "game:again");
    await waitFor(() => last(a2).phase === "playing", "game 2");

    await h.restart();
    const [a3] = await rejoinBoth(a, b);
    expect(last(a3).match).toEqual({ ...match, lastGame: null });
    const room = h.app.rooms.get(a.code)!;
    expect((await types(room.gameId)).filter((t) => t === "MatchSet")).toHaveLength(1);
  }, 30_000);

  it("a bot whose turn it was moves by itself, before anyone rejoins", async () => {
    await h.restart({ botDelayMs: () => 60_000 });
    const [a, b] = await humansAndBots();
    await emit(a.socket, "game:start");
    await playUntil([a, b], () => last(a).phase === "playing" && (last(a).whoseTurn ?? 0) >= 2);
    const { nextSeq } = h.app.rooms.get(a.code)!;

    await h.restart();
    const room = h.app.rooms.get(a.code)!;
    await waitFor(() => room.nextSeq > nextSeq, "the bot's move");
    expect(room.sockets.size).toBe(0);
  });

  it("brings back a lobby with its seats, and it can start", async () => {
    const [a, b] = await humansAndBots();
    const before = lasting(a);
    await h.restart();
    const [a2] = await rejoinBoth(a, b);
    expect(lasting(a2)).toEqual(before);
    expect((await emit(a2.socket, "game:start")).ok).toBe(true);
  });

  it("brings back the Results screen with scores, and Play again works", async () => {
    const [a, b] = await humansAndBots();
    await emit(a.socket, "game:start");
    await playUntil([a, b], () => [a, b].every((c) => last(c).phase === "finished"));
    const before = [lasting(a), lasting(b)];
    const oldRoom = h.app.rooms.get(a.code)!;
    expect(await status(oldRoom.gameId)).toBe("finished");

    await h.restart();
    const [a2, b2] = await rejoinBoth(a, b);
    expect([lasting(a2), lasting(b2)]).toEqual(before);

    expect((await emit(a2.socket, "game:again")).ok).toBe(true);
    await waitFor(() => last(a2).phase === "playing", "game 2");
    expect(last(a2).players.map((p) => p.score)).toEqual(before[0]!.players.map((p) => p.score));
  }, 30_000);

  it("keeps the last activity time from the newest event", async () => {
    const [a] = await h.lobbyOf(1);
    const { gameId } = h.app.rooms.get(a!.code)!;
    await backdate(gameId, 29);
    await h.restart();
    const idleMinutes = (Date.now() - h.app.rooms.get(a!.code)!.lastActivity) / 60_000;
    expect(idleMinutes).toBeGreaterThan(28.9);
    expect(idleMinutes).toBeLessThan(29.5);
  });

  it("abandons a lobby or game idle for more than 30 minutes, once", async () => {
    const [lobby] = await h.lobbyOf(1);
    const [a, b] = await h.lobbyOf(2);
    await emit(a!.socket, "game:start");
    await waitFor(() => last(b!).phase === "playing", "start");
    const ids = [lobby!, a!].map((c) => h.app.rooms.get(c.code)!.gameId);
    for (const id of ids) await backdate(id, 31);

    await h.restart();
    await h.restart();

    expect(h.app.rooms.size).toBe(0);
    for (const id of ids) {
      expect(await status(id)).toBe("finished");
      const log = await types(id);
      expect(log.at(-1)).toBe("GameAbandoned");
      expect(log.filter((t) => t === "GameAbandoned")).toHaveLength(1);
    }
    const { res } = await h.rejoin(a!.code, a!.seatToken);
    expect(res).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });
  });

  it("leaves an old finished game alone", async () => {
    const [a, b] = await h.lobbyOf(2);
    await emit(a!.socket, "game:start");
    await playUntil([a!, b!], () => [a!, b!].every((c) => last(c).phase === "finished"));
    const { gameId } = h.app.rooms.get(a!.code)!;
    await backdate(gameId, 31);
    await h.restart();
    expect(h.app.rooms.size).toBe(0);
    expect((await types(gameId)).at(-1)).toBe("GameFinished");
  }, 30_000);

  it("does not bring back a room that every human has left", async () => {
    const [a] = await h.lobbyOf(1);
    await emit(a!.socket, "room:addBot", { difficulty: "easy" });
    const { gameId } = h.app.rooms.get(a!.code)!;
    await emit(a!.socket, "room:leave");
    await h.restart();
    expect(h.app.rooms.size).toBe(0);
    expect((await types(gameId)).at(-1)).toBe("GameAbandoned");
  });

  it("skips a log it cannot replay and still recovers the others", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const corrupt: GameEvent[] = [
      { type: "GameCreated", payload: {} },
      { type: "Passed", payload: { seat: 0 } },
    ];
    await h.store.createGame("BAD22", corrupt);
    const [a] = await h.lobbyOf(1);
    await h.restart();
    expect(h.app.rooms.all().map((r) => r.code)).toEqual([a!.code]);
    expect(error).toHaveBeenCalledOnce();
  });
});
