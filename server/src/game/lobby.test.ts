import { describe, expect, it } from "vitest";
import { cardValue, isGameOver, type Card } from "@tien-len/rules";
import {
  decideAddBot,
  decideLeave,
  decidePass,
  decidePlay,
  decideRestart,
  decideStart,
  type Decision,
} from "./decide";
import {
  applyEvent,
  replay,
  seatsAfterLeave,
  type Difficulty,
  type GameEvent,
  type RoomState,
} from "./events";
import { chooseEasyMove } from "./bots/easy";
import { toBotView } from "./bots/view";
import { seededRandomInt } from "../testing/prng";

const created: GameEvent = { type: "GameCreated", payload: {} };
const human = (seat: number, name = `P${seat}`): GameEvent => ({
  type: "PlayerJoined",
  payload: { seat, name, tokenHash: `hash-${name}` },
});
/** Without difficulty, like events logged before bot levels existed. */
const bot = (seat: number, n: number): GameEvent => ({
  type: "PlayerJoined",
  payload: { seat, name: `Bot ${n}`, bot: true },
});
const leveledBot = (seat: number, n: number, difficulty: Difficulty): GameEvent => ({
  type: "PlayerJoined",
  payload: { seat, name: `Bot ${n}`, bot: true, difficulty },
});
const left = (seat: number): GameEvent => ({ type: "PlayerLeft", payload: { seat } });

const names = (s: RoomState) => s.players.map((p) => p.name);
const seats = (s: RoomState) => s.players.map((p) => p.seat);

describe("PlayerLeft", () => {
  it("host leaves: seat 1 becomes host (seat 0) and the rest shift down", () => {
    const s = replay([created, human(0), human(1), human(2), left(0)]);
    expect(names(s)).toEqual(["P1", "P2"]);
    expect(seats(s)).toEqual([0, 1]);
  });

  it("a middle seat leaves: later seats shift down, earlier ones stay", () => {
    const s = replay([created, human(0), human(1), human(2), human(3), left(1)]);
    expect(names(s)).toEqual(["P0", "P2", "P3"]);
    expect(seats(s)).toEqual([0, 1, 2]);
  });

  it("the last seat leaves: nobody else moves", () => {
    const s = replay([created, human(0), human(1), left(1)]);
    expect(names(s)).toEqual(["P0"]);
  });

  it("each player's tokenHash moves with them to the new seat", () => {
    const s = replay([created, human(0), human(1), human(2), left(0)]);
    expect(s.players.map((p) => [p.seat, p.tokenHash])).toEqual([
      [0, "hash-P1"],
      [1, "hash-P2"],
    ]);
  });

  it("a freed seat can be taken by a new joiner", () => {
    const s = replay([created, human(0), human(1), human(2), left(1), human(2, "New")]);
    expect(names(s)).toEqual(["P0", "P2", "New"]);
  });

  it("when the host leaves, the lowest remaining human becomes host, not a bot", () => {
    const s = replay([created, human(0), bot(1, 1), human(2), left(0)]);
    expect(names(s)).toEqual(["P2", "Bot 1"]);
    expect(s.players[0]?.bot).toBe(false);
    expect(s.players[1]?.bot).toBe(true);
  });

  it("seatsAfterLeave maps old seats to new seats", () => {
    const s = replay([created, human(0), human(1), human(2)]);
    expect([...seatsAfterLeave(s.players, 1)]).toEqual([
      [0, 0],
      [2, 1],
    ]);
    expect([...seatsAfterLeave(s.players, 0)]).toEqual([
      [1, 0],
      [2, 1],
    ]);
  });

  it("is rejected by applyEvent once the game has started or for a missing seat", () => {
    const lobby = replay([created, human(0), human(1)]);
    expect(() => applyEvent(lobby, left(5))).toThrow();
    const started = startedState();
    expect(() => applyEvent(started, left(1))).toThrow();
    const leftMidGame: GameEvent = { type: "PlayerLeft", payload: { seat: 1, phase: "playing" } };
    expect(() => applyEvent(lobby, leftMidGame)).toThrow();
    const after = applyEvent(started, leftMidGame);
    expect(() => applyEvent(after, leftMidGame)).toThrow();
    expect(() => applyEvent(after, leveledBot(1, 1, "medium"))).toThrow();
  });
});

function startedState(): RoomState {
  const lobby = replay([created, human(0), human(1)]);
  const d = decideStart(lobby, 0, seededRandomInt(1));
  if (!d.ok) throw new Error(d.code);
  return d.events.reduce(applyEvent, lobby);
}

describe("decideLeave", () => {
  const lobby = replay([created, human(0), human(1)]);

  it("in the lobby it appends PlayerLeft", () => {
    expect(decideLeave(lobby, 1)).toEqual({ ok: true, events: [left(1)] });
  });

  it("during a game the host role moves, and the game ends if one player is left", () => {
    expect(decideLeave(startedState(), 0)).toEqual({
      ok: true,
      events: [
        { type: "PlayerLeft", payload: { seat: 0, phase: "playing", host: 1 } },
        { type: "GameFinished", payload: { finishOrder: [1, 0] } },
      ],
    });
  });
});

describe("decideAddBot", () => {
  const lobby = replay([created, human(0), human(1)]);

  it("appends a bot with no token and the chosen level, named Bot 1, Bot 2, ...", () => {
    const d1 = decideAddBot(lobby, 0, "hard");
    expect(d1).toEqual({ ok: true, events: [leveledBot(2, 1, "hard")] });
    const s = replay([created, human(0), bot(1, 1)]);
    expect(decideAddBot(s, 0, "medium")).toEqual({
      ok: true,
      events: [leveledBot(2, 2, "medium")],
    });
  });

  it("is for the host only, in the lobby only, and not when full", () => {
    expect(decideAddBot(lobby, 1, "easy")).toEqual({ ok: false, code: "NOT_HOST" });
    expect(decideAddBot(startedState(), 0, "easy")).toEqual({
      ok: false,
      code: "GAME_ALREADY_STARTED",
    });
    const full = replay([created, human(0), bot(1, 1), bot(2, 2), bot(3, 3)]);
    expect(decideAddBot(full, 0, "easy")).toEqual({ ok: false, code: "ROOM_FULL" });
  });

  it("replay keeps the level, and treats an old bot event without one as easy", () => {
    const s = replay([created, human(0), bot(1, 1), leveledBot(2, 2, "hard")]);
    expect(s.players.map((p) => p.difficulty)).toEqual([null, "easy", "hard"]);
  });

  it("bots have no token and are flagged in the room state", () => {
    const s = replay([created, human(0), bot(1, 1)]);
    expect(s.players[1]).toMatchObject({ bot: true, tokenHash: null });
    expect(s.players[0]).toMatchObject({ bot: false });
  });
});

/** Plays a started 2-player game to the end with easy-bot moves for both seats. */
function finishedState(): RoomState {
  let s = startedState();
  while (s.game && !isGameOver(s.game)) {
    const seat = s.game.whoseTurn;
    const move = chooseEasyMove(toBotView(s, seat));
    const d = move.type === "play" ? decidePlay(s, seat, move.cards) : decidePass(s, seat);
    if (!d.ok) throw new Error(d.code);
    s = d.events.reduce(applyEvent, s);
  }
  return s;
}

describe("decideRestart (play again)", () => {
  it("is for the host only and only when the game is finished", () => {
    const done = finishedState();
    expect(done.phase).toBe("finished");
    expect(decideRestart(done, 1, seededRandomInt(2))).toEqual({ ok: false, code: "NOT_HOST" });
    expect(decideRestart(startedState(), 0, seededRandomInt(2))).toEqual({
      ok: false,
      code: "GAME_NOT_FINISHED",
    });
  });

  it("deals a new game led by the previous winner with no required card", () => {
    const done = finishedState();
    const winner = done.game?.finished[0] as number;
    const d = decideRestart(done, 0, seededRandomInt(2));
    if (!d.ok) throw new Error(d.code);
    const next = d.events.reduce(applyEvent, done);
    expect(next.phase).toBe("playing");
    expect(next.game?.whoseTurn).toBe(winner);
    expect(next.game?.requiredCard).toBeNull();
    expect(next.game?.finished).toEqual([]);
    const all = (next.game?.hands ?? []).flat() as Card[];
    expect(new Set(all.map(cardValue)).size).toBe(26);
  });

  it("replays from the event log, and a third game works too", () => {
    const events: GameEvent[] = [created, human(0), human(1)];
    let live = replay(events);
    const run = (d: ReturnType<typeof decideStart>) => {
      if (!d.ok) throw new Error(d.code);
      events.push(...d.events);
      live = d.events.reduce(applyEvent, live);
    };
    run(decideStart(live, 0, seededRandomInt(5)));
    for (let g = 0; g < 3; g++) {
      while (live.game && !isGameOver(live.game)) {
        const seat = live.game.whoseTurn;
        const move = chooseEasyMove(toBotView(live, seat));
        run(move.type === "play" ? decidePlay(live, seat, move.cards) : decidePass(live, seat));
      }
      expect(live.phase).toBe("finished");
      if (g < 2) run(decideRestart(live, 0, seededRandomInt(10 + g)));
    }
    expect(replay(events)).toEqual(live);
  });
});

const leftOnResults = (seat: number, host?: number): GameEvent => ({
  type: "PlayerLeft",
  payload: host === undefined ? { seat, phase: "finished" } : { seat, phase: "finished", host },
});

/** A finished game with n humans (easy-bot moves), plus a way to append further decisions. */
function finishedGame(n: number, seed = 3) {
  const events: GameEvent[] = [created, ...Array.from({ length: n }, (_, i) => human(i))];
  let live = replay(events);
  const run = (d: Decision) => {
    if (!d.ok) throw new Error(d.code);
    events.push(...d.events);
    live = d.events.reduce(applyEvent, live);
  };
  run(decideStart(live, 0, seededRandomInt(seed)));
  while (live.game && !isGameOver(live.game)) {
    const seat = live.game.whoseTurn;
    const move = chooseEasyMove(toBotView(live, seat));
    run(move.type === "play" ? decidePlay(live, seat, move.cards) : decidePass(live, seat));
  }
  return {
    events,
    run,
    get live() {
      return live;
    },
  };
}

describe("host", () => {
  it("is seat 0 in the lobby, also after seats are renumbered", () => {
    expect(replay([created, human(0), human(1)]).host).toBe(0);
    expect(replay([created, human(0), human(1), human(2), left(0)]).host).toBe(0);
  });
});

describe("leaving on the Results screen", () => {
  it("keeps every seat number, frees the token and marks the player as left", () => {
    const g = finishedGame(3);
    const before = g.live;
    const d = decideLeave(before, 1, new Set([0, 2]));
    expect(d).toEqual({ ok: true, events: [leftOnResults(1)] });
    g.run(d);
    expect(g.live.players.map((p) => [p.seat, p.left, p.tokenHash])).toEqual([
      [0, false, "hash-P0"],
      [1, true, null],
      [2, false, "hash-P2"],
    ]);
    expect(g.live.phase).toBe("finished");
    expect(g.live.game?.finished).toEqual(before.game?.finished);
    expect(g.live.host).toBe(0);
  });

  it("when the host leaves, the lowest-numbered connected human becomes host", () => {
    const g = finishedGame(4);
    expect(decideLeave(g.live, 0, new Set([2, 3]))).toEqual({
      ok: true,
      events: [leftOnResults(0, 2)],
    });
    g.run(decideLeave(g.live, 0, new Set([2, 3])));
    expect(g.live.host).toBe(2);
  });

  it("falls back to the lowest remaining human when nobody else is connected", () => {
    const g = finishedGame(3);
    expect(decideLeave(g.live, 0, new Set())).toEqual({ ok: true, events: [leftOnResults(0, 1)] });
  });

  it("derives the host on replay when the event does not name one", () => {
    const g = finishedGame(3);
    const s = applyEvent(g.live, leftOnResults(0));
    expect(s.host).toBe(1);
  });

  it("skips bots and left players when picking a host", () => {
    const events: GameEvent[] = [created, human(0), bot(1, 1), human(2)];
    let s = replay(events);
    const start = decideStart(s, 0, seededRandomInt(4));
    if (!start.ok) throw new Error(start.code);
    s = start.events.reduce(applyEvent, s);
    while (s.game && !isGameOver(s.game)) {
      const seat = s.game.whoseTurn;
      const move = chooseEasyMove(toBotView(s, seat));
      const d = move.type === "play" ? decidePlay(s, seat, move.cards) : decidePass(s, seat);
      if (!d.ok) throw new Error(d.code);
      s = d.events.reduce(applyEvent, s);
    }
    expect(applyEvent(s, leftOnResults(0)).host).toBe(2);
  });

  it("rejects bad events: no phase marker, already left, or a host that cannot host", () => {
    const g = finishedGame(3);
    expect(() => applyEvent(g.live, left(1))).toThrow();
    const after = applyEvent(g.live, leftOnResults(1));
    expect(() => applyEvent(after, leftOnResults(1))).toThrow();
    expect(() => applyEvent(g.live, leftOnResults(0, 0))).toThrow();
    expect(() => applyEvent(after, leftOnResults(0, 1))).toThrow();
  });

  it("only the current host may play again, start or add bots", () => {
    const g = finishedGame(3);
    g.run(decideLeave(g.live, 0, new Set([1, 2])));
    expect(decideRestart(g.live, 0, seededRandomInt(8))).toEqual({ ok: false, code: "NOT_HOST" });
    expect(decideRestart(g.live, 2, seededRandomInt(8))).toEqual({ ok: false, code: "NOT_HOST" });
    expect(decideRestart(g.live, 1, seededRandomInt(8)).ok).toBe(true);
  });

  it("play again is for those who stayed, led by the best of them, with new seat numbers", () => {
    const g = finishedGame(4);
    const [first, second] = g.live.game!.finished as [number, number];
    g.run(decideLeave(g.live, first, new Set([0, 1, 2, 3])));
    const stay = [0, 1, 2, 3].filter((s) => s !== first);
    const before = g.live;
    const d = decideRestart(g.live, g.live.host, seededRandomInt(9));
    if (!d.ok) throw new Error(d.code);
    expect(d.events).toMatchObject([
      { type: "GameStarted", payload: { seats: stay, leader: stay.indexOf(second) } },
    ]);
    g.run(d);
    expect(g.live.players).toEqual(stay.map((old, seat) => ({ ...before.players[old], seat })));
    expect(g.live.game?.hands).toHaveLength(3);
    expect(g.live.stats).toHaveLength(3);
    expect(g.live.host).toBe(stay.indexOf(before.host));
    expect(replay(g.events)).toEqual(g.live);
  });

  it("the host can add bots after a game, up to four players; a new one never leads", () => {
    const g = finishedGame(3);
    const [first] = g.live.game!.finished as [number];
    g.run(decideLeave(g.live, first, new Set([0, 1, 2])));
    const { host } = g.live;
    const other = [0, 1, 2].find((s) => s !== host && s !== first)!;
    expect(decideAddBot(g.live, other, "easy")).toEqual({ ok: false, code: "NOT_HOST" });
    g.run(decideAddBot(g.live, host, "hard"));
    g.run(decideAddBot(g.live, host, "easy"));
    expect(names(g.live)).toEqual(["P0", "P1", "P2", "Bot 1", "Bot 2"]);
    expect(decideAddBot(g.live, host, "easy")).toEqual({ ok: false, code: "ROOM_FULL" });
    g.run(decideRestart(g.live, host, seededRandomInt(9)));
    expect(g.live.players.slice(2)).toMatchObject([
      { seat: 2, name: "Bot 1", difficulty: "hard", score: 0 },
      { seat: 3, name: "Bot 2", difficulty: "easy", score: 0 },
    ]);
    expect(g.live.game!.whoseTurn).toBeLessThan(2);
    expect(replay(g.events)).toEqual(g.live);
  });

  it("play again needs two players", () => {
    const g = finishedGame(2);
    g.run(decideLeave(g.live, 1, new Set([0])));
    expect(decideRestart(g.live, 0)).toEqual({ ok: false, code: "NOT_ENOUGH_PLAYERS" });
  });

  it("play again with nobody having left adds no bots", () => {
    const g = finishedGame(3);
    const d = decideRestart(g.live, 0, seededRandomInt(9));
    if (!d.ok) throw new Error(d.code);
    expect(d.events.map((e) => e.type)).toEqual(["GameStarted"]);
  });

  it("a bot cannot be added to a seat that was not left, nor after the game started", () => {
    const g = finishedGame(3);
    expect(() => applyEvent(g.live, bot(1, 1))).toThrow();
  });
});
