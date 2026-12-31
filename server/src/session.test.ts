import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyAction, cardValue, fullDeck, startLaterGame } from "@tien-len/rules";
import { replay } from "./game/events";
import { botDelayMs, botWaitMs } from "./socket";
import { attachBot, pickMove } from "./testing/bot";
import { resetTables } from "./testing/db";
import { createHarness, emit, last, waitFor, type Client } from "./testing/harness";
import { seededRandomInt } from "./testing/prng";

const h = createHarness({ rand: seededRandomInt(77), botDelayMs: () => 60 });
beforeAll(() => h.start());
beforeEach(async () => {
  vi.spyOn(console, "error");
  await resetTables(h.pool);
});
afterEach(async () => {
  await h.closeSockets();
  // The server logs a conflict or a crashed bot turn here; neither may happen in a normal game.
  const logged = vi.mocked(console.error).mock.calls;
  vi.restoreAllMocks();
  expect(logged).toEqual([]);
});
afterAll(() => h.stop());

/** attachBot only reacts to new states, so nudge a client whose turn state already arrived. */
function playOn(...clients: Pick<Client, "socket" | "states">[]) {
  for (const c of clients) {
    attachBot(c.socket);
    const move = pickMove(last(c));
    if (move?.type === "play") c.socket.emit("game:play", { cards: move.cards });
    else if (move) c.socket.emit("game:pass");
  }
}

const names = (c: Client) => last(c).players.map((p) => p.name);

async function expectReplayMatchesLive(code: string) {
  const room = h.app.rooms.get(code)!;
  expect(replay(await h.store.load(room.gameId))).toEqual(room.state);
}

describe("room:rejoin", () => {
  it("restores the same hand after a drop mid-game, and the player can keep playing", async () => {
    const clients = await h.lobbyOf(3);
    const [a, b, c] = clients as [Client, Client, Client];
    await emit(a.socket, "game:start");
    await waitFor(() => clients.every((x) => last(x)?.phase === "playing"), "start");

    // The leader makes the first move so we really are mid-game.
    const leader = clients.find((x) => last(x).whoseTurn === x.seat)!;
    const first = pickMove(last(leader));
    if (first?.type !== "play") throw new Error("the leader must play");
    await emit(leader.socket, "game:play", { cards: first.cards });
    await waitFor(() => last(a).whoseTurn !== leader.seat, "turn moves on");

    const dropped = c.seat === leader.seat ? b : c;
    const handBefore = last(dropped).hand;
    dropped.socket.disconnect();
    const others = clients.filter((x) => x !== dropped);
    await waitFor(
      () => others.every((x) => last(x).disconnected.includes(dropped.seat)),
      "disconnected badge",
    );

    const back = await h.rejoin(dropped.code, dropped.seatToken);
    expect(back.res).toMatchObject({ ok: true, seat: dropped.seat });
    await waitFor(() => back.states.length > 0, "state after rejoin");
    expect(last(back).hand).toEqual(handBefore);
    expect(last(back).seat).toBe(dropped.seat);
    await waitFor(() => others.every((x) => last(x).disconnected.length === 0), "badge cleared");

    playOn(back, ...others);
    await waitFor(() => last(back)?.phase === "finished", "game finished", 20000);
    await expectReplayMatchesLive(a.code);
  }, 30000);

  it("rejects a wrong token, an unknown room, and a socket already in a room", async () => {
    const [host] = await h.lobbyOf(2);
    const wrong = await h.rejoin(host!.code, "0".repeat(64));
    expect(wrong.res).toMatchObject({ ok: false, code: "INVALID_TOKEN" });
    expect(last(wrong)).toBeUndefined();

    const nope = await h.rejoin("ZZZZZ", host!.seatToken);
    expect(nope.res).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });

    const again = await emit(host!.socket, "room:rejoin", {
      code: host!.code,
      seatToken: host!.seatToken,
    });
    expect(again).toMatchObject({ ok: false, code: "ALREADY_IN_ROOM" });
  });

  it("disconnects the old socket of that seat when it is still connected", async () => {
    const [host, guest] = await h.lobbyOf(2);
    const back = await h.rejoin(host!.code, host!.seatToken);
    expect(back.res.ok).toBe(true);
    await waitFor(() => !host!.socket.connected, "old socket kicked");
    await waitFor(() => last(guest!).players.length === 2, "state");
    // The kicked socket's disconnect must not mark the seat disconnected again.
    await new Promise((r) => setTimeout(r, 50));
    expect(last(guest!).disconnected).toEqual([]);
    expect(await emit(host!.socket.connect(), "game:start")).toMatchObject({ ok: false });
  });

  it("marks a seat disconnected in the lobby and clears it on rejoin", async () => {
    const [host, guest] = await h.lobbyOf(2);
    guest!.socket.disconnect();
    await waitFor(() => last(host!).disconnected.includes(1), "badge");
    const back = await h.rejoin(guest!.code, guest!.seatToken);
    expect(back.res.ok).toBe(true);
    await waitFor(() => last(host!).disconnected.length === 0, "badge cleared");
  });
});

describe("room:leave", () => {
  it("host leaves: seat 1 becomes host and everyone gets a fresh state with their new seat", async () => {
    const [host, p1, p2] = (await h.lobbyOf(3)) as [Client, Client, Client];
    expect(await emit(host.socket, "room:leave")).toMatchObject({ ok: true });
    await waitFor(() => last(p1).players.length === 2 && last(p2).players.length === 2, "state");
    expect(names(p1)).toEqual(["P1", "P2"]);
    expect(last(p1).seat).toBe(0);
    expect(last(p2).seat).toBe(1);
    // The new host can start; the old host cannot act any more.
    expect(await emit(host.socket, "game:start")).toMatchObject({ ok: false, code: "NOT_IN_ROOM" });
    expect((await emit(p1.socket, "game:start")).ok).toBe(true);
    await expectReplayMatchesLive(host.code);
  });

  it("a middle seat leaves: later seats shift down", async () => {
    const [a, b, c, d] = (await h.lobbyOf(4)) as [Client, Client, Client, Client];
    expect((await emit(b.socket, "room:leave")).ok).toBe(true);
    await waitFor(() => [a, c, d].every((x) => last(x).players.length === 3), "state");
    expect([last(a).seat, last(c).seat, last(d).seat]).toEqual([0, 1, 2]);
    expect(names(d)).toEqual(["P0", "P2", "P3"]);
    await expectReplayMatchesLive(a.code);
  });

  it("a player whose seat number changed can still rejoin with the original token", async () => {
    const [host, p1, p2] = (await h.lobbyOf(3)) as [Client, Client, Client];
    await emit(host.socket, "room:leave");
    await waitFor(() => last(p2).seat === 1, "renumbered");
    p2.socket.disconnect();
    await waitFor(() => last(p1).disconnected.includes(1), "badge on the new seat number");
    const back = await h.rejoin(p2.code, p2.seatToken);
    expect(back.res).toMatchObject({ ok: true, seat: 1 });
    p1.socket.disconnect();
    const back1 = await h.rejoin(p1.code, p1.seatToken);
    expect(back1.res).toMatchObject({ ok: true, seat: 0 });
  });

  it("the leaver's token stops working and they can start over in another room", async () => {
    const [host, guest] = await h.lobbyOf(2);
    await emit(guest!.socket, "room:leave");
    const back = await h.rejoin(host!.code, guest!.seatToken);
    expect(back.res).toMatchObject({ ok: false, code: "INVALID_TOKEN" });
    const fresh = await emit<{ code: string }>(guest!.socket, "room:create", { name: "Again" });
    expect(fresh.ok).toBe(true);
  });

  it("removes the room when the last human leaves, even if bots are seated", async () => {
    const [host] = await h.lobbyOf(1);
    await emit(host!.socket, "room:addBot", { difficulty: "easy" });
    await waitFor(() => last(host!).players.length === 2, "bot");
    expect((await emit(host!.socket, "room:leave")).ok).toBe(true);
    expect(h.app.rooms.get(host!.code)).toBeUndefined();
    const late = await emit(h.open().socket, "room:join", { code: host!.code, name: "x" });
    expect(late).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });
  });

  it("host leaves with a bot at seat 1 and a human at seat 2: the human becomes host", async () => {
    const [host, p1] = (await h.lobbyOf(2)) as [Client, Client];
    await emit(host.socket, "room:addBot", { difficulty: "easy" }); // seat 2
    await waitFor(() => last(p1).players.length === 3, "bot");
    await emit(host.socket, "room:leave");
    await waitFor(() => last(p1).players.length === 2, "state");
    expect(last(p1).seat).toBe(0);
    expect(last(p1).players.map((p) => p.bot)).toEqual([false, true]);
  });

  it("during a game: the others play on, also after a restart from Postgres", async () => {
    const [host, guest, third] = (await h.lobbyOf(3)) as [Client, Client, Client];
    await emit(host.socket, "game:start");
    expect((await emit(guest.socket, "room:leave")).ok).toBe(true);
    await waitFor(() => last(host).players[1]?.left === true, "left");
    await expectReplayMatchesLive(host.code);
    await h.restart();
    const back = await h.rejoin(host.code, host.seatToken);
    const back3 = await h.rejoin(third.code, third.seatToken);
    expect([back.res.ok, back3.res.ok]).toEqual([true, true]);
    expect((await h.rejoin(guest.code, guest.seatToken)).res.code).toBe("INVALID_TOKEN");
    playOn(back, back3);
    await waitFor(() => last(back)?.phase === "finished", "game finished", 20000);
    expect(last(back).finishOrder[2]).toBe(1);
    await expectReplayMatchesLive(host.code);
  }, 30000);
});

/** n humans play a game to the end (easy singles); everyone is on the Results screen. */
async function finishedRoom(n: number) {
  const clients = await h.lobbyOf(n);
  for (const c of clients) attachBot(c.socket);
  await emit(clients[0]!.socket, "game:start");
  await waitFor(() => clients.every((c) => last(c)?.phase === "finished"), "finish", 20000);
  return clients;
}

describe("room:leave on the Results screen", () => {
  it("host leaves and the next human can start again, with new seat numbers", async () => {
    const [host, p1, p2] = (await finishedRoom(3)) as [Client, Client, Client];
    expect((await emit(host.socket, "room:leave")).ok).toBe(true);
    await waitFor(() => last(p1).host === 1 && last(p2).host === 1, "host moves");
    expect([last(p1).seat, last(p2).seat]).toEqual([1, 2]);
    expect(last(p1).players.map((p) => p.left)).toEqual([true, false, false]);
    expect(last(p1).disconnected).toEqual([]);

    expect(await emit(p2.socket, "game:again")).toMatchObject({ ok: false, code: "NOT_HOST" });
    expect((await emit(p1.socket, "game:again")).ok).toBe(true);
    await waitFor(() => last(p2).phase === "playing", "next game");
    expect(names(p2)).toEqual(["P1", "P2"]);
    expect([last(p1).seat, last(p2).seat, last(p2).host]).toEqual([0, 1, 0]);
    expect(last(p1).hand).toHaveLength(13);
    expect(last(p1).finishOrder).toEqual([]);
    await expectReplayMatchesLive(host.code);
  }, 40000);

  it("the leaving player's token no longer rejoins, and they can create a new room", async () => {
    const [host, p1] = (await finishedRoom(2)) as [Client, Client];
    await emit(p1.socket, "room:leave");
    const back = await h.rejoin(host.code, p1.seatToken);
    expect(back.res).toMatchObject({ ok: false, code: "INVALID_TOKEN" });
    expect((await emit(p1.socket, "room:create", { name: "Again" })).ok).toBe(true);
    // The host is unchanged when a non-host leaves.
    await waitFor(() => last(host).players[1]?.left === true, "left badge");
    expect(last(host).host).toBe(0);
  }, 30000);

  it("removes the room when the last human leaves", async () => {
    const [host, p1] = (await finishedRoom(2)) as [Client, Client];
    await emit(p1.socket, "room:leave");
    expect(h.app.rooms.get(host.code)).toBeDefined();
    await emit(host.socket, "room:leave");
    expect(h.app.rooms.get(host.code)).toBeUndefined();
  }, 30000);

  it("a human who is the only one left can add a bot and play again", async () => {
    const [host, p1] = (await finishedRoom(2)) as [Client, Client];
    await emit(p1.socket, "room:leave");
    // The fast game used up most of the 10 requests per second a socket may send.
    await new Promise((r) => setTimeout(r, 500));
    expect(await emit(host.socket, "game:again")).toMatchObject({ code: "NOT_ENOUGH_PLAYERS" });
    expect((await emit(host.socket, "room:addBot", { difficulty: "easy" })).ok).toBe(true);
    expect(await emit(host.socket, "game:again")).toMatchObject({ ok: true });
    await waitFor(() => last(host).phase === "playing", "next game");
    expect(last(host).players[1]).toMatchObject({ bot: true });
  }, 30000);
});

describe("room:addBot", () => {
  it("fills the next empty seat with a token-less bot, host only, never during a game", async () => {
    const [host, guest] = (await h.lobbyOf(2)) as [Client, Client];
    expect(await emit(guest.socket, "room:addBot", { difficulty: "easy" })).toMatchObject({
      ok: false,
      code: "NOT_HOST",
    });
    expect((await emit(host.socket, "room:addBot", { difficulty: "easy" })).ok).toBe(true);
    await waitFor(() => last(guest).players.length === 3, "bot");
    expect(last(guest).players.map((p) => [p.name, p.bot])).toEqual([
      ["P0", false],
      ["P1", false],
      ["Bot 1", true],
    ]);
    expect(last(guest).disconnected).toEqual([]);

    const row = await h.pool.query(
      "SELECT payload FROM game_events WHERE type = 'PlayerJoined' AND payload->>'bot' = 'true'",
    );
    expect(row.rows[0].payload).toEqual({ seat: 2, name: "Bot 1", bot: true, difficulty: "easy" });
    expect(last(guest).players[2]).toMatchObject({ bot: true, difficulty: "easy" });
    expect(await emit(host.socket, "room:addBot")).toMatchObject({ code: "INVALID_PAYLOAD" });
    expect(await emit(host.socket, "room:addBot", { difficulty: "expert" })).toMatchObject({
      code: "INVALID_PAYLOAD",
    });

    expect((await emit(host.socket, "room:addBot", { difficulty: "easy" })).ok).toBe(true);
    expect(await emit(host.socket, "room:addBot", { difficulty: "easy" })).toMatchObject({
      code: "ROOM_FULL",
    });
    await emit(host.socket, "game:start");
    expect(await emit(host.socket, "room:addBot", { difficulty: "easy" })).toMatchObject({
      code: "GAME_ALREADY_STARTED",
    });
  });
});

describe("bots in a game", () => {
  it("one human plus three bots play full games, and play again works", async () => {
    const [host] = await h.lobbyOf(1);
    for (let i = 0; i < 3; i++) await emit(host!.socket, "room:addBot", { difficulty: "easy" });
    await waitFor(() => last(host!).players.length === 4, "bots");
    attachBot(host!.socket);

    // Nobody but the host can restart; not before the game ends either.
    expect(await emit(host!.socket, "game:again")).toMatchObject({ code: "GAME_NOT_FINISHED" });
    await emit(host!.socket, "game:start");
    await waitFor(() => last(host!).phase === "finished", "game 1", 20000);
    expect(new Set(last(host!).finishOrder).size).toBe(4);
    const winner = last(host!).finishOrder[0];

    expect((await emit(host!.socket, "game:again")).ok).toBe(true);
    await waitFor(() => last(host!).phase === "playing", "game 2 starts");
    expect(last(host!).finishOrder).toEqual([]);
    expect(last(host!).hand).toHaveLength(13);
    expect(last(host!).whoseTurn === winner || last(host!).table !== null).toBe(true);
    await waitFor(() => last(host!).phase === "finished", "game 2", 20000);
    await expectReplayMatchesLive(host!.code);

    // Bot moves went through the event store as ordinary Played/Passed events.
    const room = h.app.rooms.get(host!.code)!;
    const events = await h.store.load(room.gameId);
    const botSeats = new Set([1, 2, 3]);
    expect(events.some((e) => e.type === "Played" && botSeats.has(e.payload.seat))).toBe(true);
    expect(events.filter((e) => e.type === "GameStarted")).toHaveLength(2);
  }, 60000);

  it("game:again is host-only", async () => {
    const [host, guest] = (await h.lobbyOf(2)) as [Client, Client];
    attachBot(host.socket);
    attachBot(guest.socket);
    await emit(host.socket, "game:start");
    await waitFor(() => last(guest).phase === "finished", "finish", 15000);
    expect(await emit(guest.socket, "game:again")).toMatchObject({ ok: false, code: "NOT_HOST" });
  }, 30000);

  it("the first play of the first game with a bot leader includes the required card", async () => {
    const [host] = await h.lobbyOf(1);
    await emit(host!.socket, "room:addBot", { difficulty: "easy" });
    await waitFor(() => last(host!).players.length === 2, "bot");
    await emit(host!.socket, "game:start");
    await waitFor(
      () => last(host!).table !== null || last(host!).requiredCard !== null,
      "first move",
    );
    const room = h.app.rooms.get(host!.code)!;
    const started = (await h.store.load(room.gameId)).find((e) => e.type === "GameStarted");
    if (started?.type !== "GameStarted") throw new Error("no start");
    const req = started.payload.requiredCard!;
    if (started.payload.leader === 1) {
      await waitFor(() => last(host!).table !== null, "bot lead");
      expect(last(host!).table!.cards.map(cardValue)).toContain(cardValue(req));
    } else {
      expect(last(host!).requiredCard).toEqual(req);
    }
  });
});

describe("test teardown", () => {
  it("stops a game still waiting on a bot, so it cannot write after the tables are reset", async () => {
    const [host] = (await h.lobbyOf(1)) as [Client];
    await emit(host.socket, "room:addBot", { difficulty: "easy" });
    await emit(host.socket, "game:start");
    await waitFor(() => last(host).phase === "playing", "start");
    // If the human leads, play once so that it is the bot's turn.
    const move = pickMove(last(host));
    if (move?.type === "play") await emit(host.socket, "game:play", { cards: move.cards });
    expect(h.app.rooms.get(host.code)!.botTimer).toBeDefined();

    await h.closeSockets();
    await resetTables(h.pool);
    await new Promise((r) => setTimeout(r, 200)); // longer than the 60 ms bot delay
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("botDelayMs", () => {
  it("is always between 600 and 900 ms", () => {
    const rand = seededRandomInt(5);
    const delays = Array.from({ length: 500 }, () => botDelayMs(rand));
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(600);
    expect(Math.max(...delays)).toBeLessThanOrEqual(900);
    expect(new Set(delays).size).toBeGreaterThan(50);
  });
});

describe("botWaitMs", () => {
  const shortest = () => 0;
  const deck = fullDeck();
  const hands = [0, 1].map((seat) => deck.slice(seat * 13, (seat + 1) * 13));
  const start = startLaterGame(hands, [0, 1]);

  it("leaves time for the deal before the first move of a game only", () => {
    expect(botWaitMs(start, shortest)).toBe(2000);
    const played = applyAction(start, { type: "play", seat: 0, cards: hands[0]!.slice(0, 1) });
    if (!played.ok) throw new Error(played.reason);
    expect(botWaitMs(played.state, shortest)).toBe(600);
  });
});
