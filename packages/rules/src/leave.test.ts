import { describe, expect, it } from "vitest";
import { card, cardValue, fullDeck, type Card } from "./cards";
import { chooseEasyMove } from "./easyBot";
import { legalPlays } from "./legal";
import { shuffle } from "./shuffle";
import {
  applyAction,
  isGameOver,
  leaveGame,
  startFirstGame,
  startLaterGame,
  type Action,
  type GameState,
} from "./round";

/** Seeded, so that a failing game can be repeated. */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Any legal play or a pass; now and then the easy bot's move, so that games get to their end. */
function anyMove(state: GameState, rand: () => number): Action {
  const { whoseTurn: seat, table, requiredCard } = state;
  const own = state.hands[seat] as readonly Card[];
  if (rand() < 0.3) return { seat, ...chooseEasyMove({ hand: own, table, requiredCard }) };
  const plays = legalPlays(own, table?.combo ?? null, requiredCard);
  const cards = plays[Math.floor(rand() * (plays.length + (table ? 1 : 0)))];
  return cards ? { type: "play", seat, cards } : { type: "pass", seat };
}

const hand = (text: string): Card[] => text.split(" ").map(card);
const act = (state: GameState, action: Action): GameState => {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(result.reason);
  return result.state;
};
const play = (state: GameState, seat: number, text: string) =>
  act(state, { type: "play", seat, cards: hand(text) });
const pass = (state: GameState, seat: number) => act(state, { type: "pass", seat });
/** Turns go 0, 3, 2, 1. */
const four = () =>
  startLaterGame([hand("5S 9S"), hand("6S 9C"), hand("7S 9D"), hand("8S 9H")], [0]);

describe("leaveGame", () => {
  it("gives the turn to the next player, who has to beat what is on the table", () => {
    const state = leaveGame(play(four(), 0, "5S"), 3);
    expect(state.whoseTurn).toBe(2);
    expect(state.table?.seat).toBe(0);
    expect(state.left).toEqual([3]);
    expect(state.finished).toEqual([]);
  });

  it("changes neither the turn nor the table when someone else is on turn", () => {
    const before = play(four(), 0, "5S");
    const after = leaveGame(before, 1);
    expect(after).toEqual({ ...before, left: [1] });
    expect(pass(pass(after, 3), 2).whoseTurn).toBe(0);
  });

  it("the next player leads when the leaver was leading", () => {
    const state = leaveGame(four(), 0);
    expect(state).toMatchObject({ whoseTurn: 3, table: null, requiredCard: null });
  });

  it("the leaver's play still has to be beaten; if nobody does, the next player leads", () => {
    let state = leaveGame(play(four(), 0, "9S"), 0);
    expect(state).toMatchObject({ whoseTurn: 3, table: { seat: 0 } });
    expect(applyAction(state, { type: "play", seat: 3, cards: hand("8S") }).ok).toBe(false);
    state = pass(pass(state, 3), 2);
    expect(state.table?.seat).toBe(0);
    state = pass(state, 1);
    expect(state).toMatchObject({ whoseTurn: 3, table: null, passed: [] });
  });

  it("ends the round when the leaver was the last who could answer", () => {
    const state = leaveGame(pass(pass(play(four(), 0, "5S"), 3), 2), 1);
    expect(state).toMatchObject({ whoseTurn: 0, table: null, passed: [] });
  });

  it("the lowest card left opens the first game when the opener leaves", () => {
    const start = startFirstGame([hand("3S 9S"), hand("6S 4C"), hand("4S 9D")]);
    const state = leaveGame(start, 0);
    expect(state).toMatchObject({ whoseTurn: 2, requiredCard: card("4S") });
    expect(applyAction(state, { type: "play", seat: 2, cards: hand("9D") })).toMatchObject({
      reason: "MUST_INCLUDE_REQUIRED_CARD",
    });
    expect(leaveGame(state, 2)).toMatchObject({ finished: [1, 2, 0] });
    expect(leaveGame(start, 1)).toMatchObject({ whoseTurn: 0, requiredCard: card("3S") });
  });

  it("puts a later leaver above an earlier one, both below everyone who stayed", () => {
    let state = leaveGame(leaveGame(four(), 2), 0);
    expect(isGameOver(state)).toBe(false);
    state = play(pass(play(state, 3, "9H"), 1), 3, "8S");
    expect(state.finished).toEqual([3, 1, 0, 2]);
  });

  it("with two players, the one who stays wins", () => {
    const start = startFirstGame([hand("3S 9S"), hand("6S 4C")]);
    for (const seat of [0, 1]) {
      const state = leaveGame(start, seat);
      expect(isGameOver(state)).toBe(true);
      expect(state.finished).toEqual([1 - seat, seat]);
      expect(state.requiredCard).toBeNull();
    }
  });

  it("changes nothing for a player who is already out of cards, or after the game", () => {
    const state = play(startLaterGame([hand("5S"), hand("6S 9C"), hand("7S 9D")], [0]), 0, "5S");
    expect(state.finished).toEqual([0]);
    expect(leaveGame(state, 0)).toBe(state);
    const twice = leaveGame(state, 1);
    expect(twice.finished).toEqual([0, 2, 1]);
    expect(leaveGame(twice, 2)).toBe(twice);
  });
});

describe("property: leaving at any moment", () => {
  it("never blocks a game, never loses or repeats a card, and completes the finish order", () => {
    const rand = random(99);
    let leaves = 0;
    for (let game = 0; game < 1500; game++) {
      const seats = 2 + (game % 3);
      const deck = shuffle(fullDeck(), (n) => Math.floor(rand() * n));
      const hands = Array.from({ length: seats }, (_, s) => deck.slice(s * 13, s * 13 + 13));
      const dealt = hands.flat().map(cardValue).sort();
      let state = game % 2 ? startFirstGame(hands) : startLaterGame(hands, [game % seats]);
      const played: number[] = [];
      const leavers: number[] = [];
      const kept = new Map<number, readonly Card[]>();
      const chance = [0.02, 0.1, 0.5][game % 3] as number;

      for (let step = 0; !isGameOver(state); step++) {
        expect(step, `game ${game} is blocked`).toBeLessThan(1000);
        const out = [...state.finished, ...(state.left ?? [])];
        expect(out).not.toContain(state.whoseTurn);
        const turnHand = state.hands[state.whoseTurn] as readonly Card[];
        expect(turnHand.length).toBeGreaterThan(0);
        if (state.requiredCard) {
          expect(turnHand.map(cardValue)).toContain(cardValue(state.requiredCard));
        }
        if (rand() < chance) {
          const stay = hands.map((_, s) => s).filter((s) => !out.includes(s));
          const seat = stay[Math.floor(rand() * stay.length)] as number;
          kept.set(seat, state.hands[seat] as readonly Card[]);
          leavers.push(seat);
          state = leaveGame(state, seat);
          leaves++;
        } else {
          const action = anyMove(state, rand);
          if (action.type === "play") played.push(...action.cards.map(cardValue));
          state = act(state, action);
        }
        expect([...played, ...state.hands.flat().map(cardValue)].sort()).toEqual(dealt);
        for (const [seat, cards] of kept) expect(state.hands[seat]).toEqual(cards);
      }
      expect([...state.finished].sort()).toEqual(hands.map((_, s) => s));
      expect(state.finished.slice(seats - leavers.length)).toEqual([...leavers].reverse());
    }
    expect(leaves).toBeGreaterThan(1000);
  });
});
