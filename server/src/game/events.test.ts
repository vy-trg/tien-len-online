import { describe, expect, it } from "vitest";
import { fullDeck, cardValue, startFirstGame, type Card } from "@tien-len/rules";
import { deal } from "./deal";
import { shuffle } from "./shuffle";
import { applyEvent, replay, type GameEvent, type RoomState } from "./events";
import { seededRandomInt } from "../testing/prng";

const created: GameEvent = { type: "GameCreated", payload: {} };
const join = (seat: number): GameEvent => ({
  type: "PlayerJoined",
  payload: { seat, name: `P${seat}`, tokenHash: `hash${seat}` },
});

function startedEvent(players: number, seed: number): GameEvent {
  const { hands } = deal(shuffle(fullDeck(), seededRandomInt(seed)), players);
  const { whoseTurn, requiredCard } = startFirstGame(hands);
  return {
    type: "GameStarted",
    payload: { hands, leader: whoseTurn, requiredCard: requiredCard as Card },
  };
}

const lobbyEvents = (n: number): GameEvent[] => [
  created,
  ...Array.from({ length: n }, (_, i) => join(i)),
];

describe("applyEvent / replay", () => {
  it("builds a lobby from GameCreated + PlayerJoined", () => {
    const s = replay(lobbyEvents(3));
    expect(s.phase).toBe("lobby");
    expect(s.players.map((p) => p.name)).toEqual(["P0", "P1", "P2"]);
    expect(s.game).toBeNull();
  });

  it("starts the game with the dealt hands, leader and required card from the event", () => {
    const start = startedEvent(4, 1);
    const s = replay([...lobbyEvents(4), start]);
    if (start.type !== "GameStarted") throw new Error("unreachable");
    expect(s.phase).toBe("playing");
    expect(s.game?.hands).toEqual(start.payload.hands);
    expect(s.game?.whoseTurn).toBe(start.payload.leader);
    expect(s.game?.requiredCard).toEqual(start.payload.requiredCard);
  });

  it("applies Played and Passed through the rules reducer", () => {
    const start = startedEvent(4, 2);
    if (start.type !== "GameStarted") throw new Error("unreachable");
    const { leader, requiredCard, hands } = start.payload;
    const s0 = replay([...lobbyEvents(4), start]);
    const s1 = applyEvent(s0, {
      type: "Played",
      payload: { seat: leader, cards: [requiredCard as Card] },
    });
    expect(s1.game?.hands[leader]).toHaveLength(12);
    expect(s1.game?.table?.seat).toBe(leader);
    expect(hands[leader]).toHaveLength(13);
    const next = s1.game?.whoseTurn as number;
    const s2 = applyEvent(s1, { type: "Passed", payload: { seat: next } });
    expect(s2.game?.passed).toEqual([next]);
  });

  it("does not mutate the previous state", () => {
    const start = startedEvent(4, 3);
    const s0 = replay([...lobbyEvents(4), start]);
    const snapshot = JSON.stringify(s0);
    if (start.type !== "GameStarted") throw new Error("unreachable");
    applyEvent(s0, {
      type: "Played",
      payload: { seat: start.payload.leader, cards: [start.payload.requiredCard as Card] },
    });
    expect(JSON.stringify(s0)).toBe(snapshot);
  });

  it("throws when an event does not fit the state", () => {
    expect(() => replay([])).toThrow();
    expect(() => applyEvent(null, join(0))).toThrow();
    expect(() => replay([created, created])).toThrow();
    expect(() => replay([created, join(1)])).toThrow(/bad seat/);
    expect(() => replay([...lobbyEvents(5)])).toThrow();
    expect(() => replay([...lobbyEvents(2), startedEvent(4, 1)])).toThrow(/hands/);
    expect(() => replay([...lobbyEvents(4), { type: "Passed", payload: { seat: 0 } }])).toThrow();
    const start = startedEvent(4, 4);
    expect(() => replay([...lobbyEvents(4), start, join(0)])).toThrow();
    expect(() =>
      replay([...lobbyEvents(4), start, { type: "GameFinished", payload: { finishOrder: [] } }]),
    ).toThrow();
  });

  it("rejects an illegal play in the log with the rules reason", () => {
    const start = startedEvent(4, 5);
    if (start.type !== "GameStarted") throw new Error("unreachable");
    const { leader, hands } = start.payload;
    const other = (leader + 1) % 4;
    expect(() =>
      replay([
        ...lobbyEvents(4),
        start,
        { type: "Played", payload: { seat: other, cards: [hands[other]![0] as Card] } },
      ]),
    ).toThrow(/NOT_YOUR_TURN/);
  });

  it("replays a full random game to a finished state with a complete finish order", () => {
    const start = startedEvent(4, 6);
    let state = replay([...lobbyEvents(4), start]);
    const events: GameEvent[] = [...lobbyEvents(4), start];
    // Always the smallest legal single, else pass.
    while (state.game && state.game.finished.length < 4) {
      const g = state.game;
      const seat = g.whoseTurn;
      const hand = [...g.hands[seat]!].sort((a, b) => cardValue(a) - cardValue(b));
      const pick = g.requiredCard
        ? g.requiredCard
        : hand.find(
            (c) =>
              !g.table ||
              (g.table.cards.length === 1 && cardValue(c) > cardValue(g.table.cards[0]!)),
          );
      const ev: GameEvent = pick
        ? { type: "Played", payload: { seat, cards: [pick] } }
        : { type: "Passed", payload: { seat } };
      events.push(ev);
      state = applyEvent(state, ev);
    }
    events.push({
      type: "GameFinished",
      payload: { finishOrder: [...(state.game as RoomState["game"] & object).finished] },
    });
    const final = replay(events);
    expect(final.phase).toBe("finished");
    expect(new Set(final.game?.finished).size).toBe(4);
  });

  it("replays a log with GameAbandoned, in the lobby and mid-game, keeping the rest of the state", () => {
    const abandoned: GameEvent = { type: "GameAbandoned", payload: {} };
    for (const log of [lobbyEvents(2), [...lobbyEvents(2), startedEvent(2, 1)]]) {
      expect(replay([...log, abandoned])).toEqual({ ...replay(log), phase: "finished" });
    }
  });
});
