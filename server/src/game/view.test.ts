import { describe, expect, it } from "vitest";
import { cardValue, fullDeck, startFirstGame, type Card } from "@tien-len/rules";
import { deal } from "./deal";
import { applyEvent, replay, type GameEvent, type RoomState } from "./events";
import { shuffle } from "./shuffle";
import { viewFor, type StateView } from "./view";
import { seededRandomInt } from "../testing/prng";

function lobby(n: number): GameEvent[] {
  return [
    { type: "GameCreated", payload: {} },
    ...Array.from({ length: n }, (_, i): GameEvent => ({
      type: "PlayerJoined",
      payload: { seat: i, name: `P${i}`, tokenHash: `secret-hash-${i}` },
    })),
  ];
}

function start(n: number, seed: number): GameEvent {
  const { hands } = deal(shuffle(fullDeck(), seededRandomInt(seed)), n);
  const g = startFirstGame(hands);
  return {
    type: "GameStarted",
    payload: { hands, leader: g.whoseTurn, requiredCard: g.requiredCard as Card },
  };
}

const cardsIn = (v: StateView): Card[] => [
  ...v.hand,
  ...(v.table?.cards ?? []),
  ...(v.requiredCard ? [v.requiredCard] : []),
];

describe("viewFor", () => {
  it("shows only the viewer's hand and other seats' card counts", () => {
    const s = replay([...lobby(4), start(4, 1)]);
    const v = viewFor(s, 2);
    expect(v.hand).toEqual(s.game?.hands[2]);
    expect(v.players.map((p) => p.cardCount)).toEqual([13, 13, 13, 13]);
    expect(v.players.map((p) => p.name)).toEqual(["P0", "P1", "P2", "P3"]);
    expect(v.table).toBeNull();
    expect(v.finishOrder).toEqual([]);
  });

  it("never exposes token hashes", () => {
    const s = replay([...lobby(4), start(4, 1)]);
    expect(JSON.stringify(viewFor(s, 0))).not.toContain("secret-hash");
  });

  it("reveals the required card only to the seat that must lead with it", () => {
    const s = replay([...lobby(4), start(4, 1)]);
    const leader = s.game?.whoseTurn as number;
    for (let seat = 0; seat < 4; seat++) {
      const v = viewFor(s, seat);
      expect(v.requiredCard).toEqual(seat === leader ? s.game?.requiredCard : null);
    }
  });

  it("works in the lobby", () => {
    const v = viewFor(replay(lobby(2)), 1);
    expect(v.phase).toBe("lobby");
    expect(v.hand).toEqual([]);
    expect(v.whoseTurn).toBeNull();
    expect(v.players).toHaveLength(2);
  });

  it.each([2, 3, 4])(
    "in a full random %i-player game no view ever contains a card from another seat's hand",
    (players) => {
      for (const seed of [1, 2, 3]) {
        let state: RoomState = replay([...lobby(players), start(players, seed)]);
        let steps = 0;
        while (state.game && state.game.finished.length < players) {
          const g = state.game;
          for (let seat = 0; seat < players; seat++) {
            const v = viewFor(state, seat);
            const visible = new Set(cardsIn(v).map(cardValue));
            for (let other = 0; other < players; other++) {
              if (other === seat) continue;
              for (const c of g.hands[other]!) expect(visible.has(cardValue(c))).toBe(false);
            }
            expect(v.hand).toEqual(g.hands[seat]);
          }
          const seat = g.whoseTurn;
          const hand = [...g.hands[seat]!].sort((a, b) => cardValue(a) - cardValue(b));
          const pick =
            g.requiredCard ??
            hand.find((c) => !g.table || cardValue(c) > cardValue(g.table.cards[0]!));
          const ev: GameEvent = pick
            ? { type: "Played", payload: { seat, cards: [pick] } }
            : { type: "Passed", payload: { seat } };
          state = applyEvent(state, ev);
          if (++steps > 2000) throw new Error("game did not terminate");
        }
        expect(viewFor(state, 0).whoseTurn).toBeNull();
        expect(viewFor(state, 0).finishOrder).toHaveLength(players);
      }
    },
  );
});

describe("viewFor presence", () => {
  it("reports disconnected seats and which players are bots", () => {
    const s = replay([
      { type: "GameCreated", payload: {} },
      { type: "PlayerJoined", payload: { seat: 0, name: "A", tokenHash: "h" } },
      { type: "PlayerJoined", payload: { seat: 1, name: "Bot 1", bot: true } },
    ]);
    const v = viewFor(s, 0, [0]);
    expect(v.disconnected).toEqual([0]);
    expect(v.players.map((p) => p.bot)).toEqual([false, true]);
    expect(JSON.stringify(v)).not.toContain("tokenHash");
    expect(viewFor(s, 0).disconnected).toEqual([]);
    expect(v.host).toBe(0);
    expect(v.players.map((p) => p.left)).toEqual([false, false]);
  });
});
