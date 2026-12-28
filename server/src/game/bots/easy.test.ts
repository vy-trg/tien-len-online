import { describe, expect, it } from "vitest";
import {
  applyAction,
  card,
  classify,
  fullDeck,
  isGameOver,
  legalPlays,
  startFirstGame,
  type Card,
  type GameState,
  type ValidCombo,
} from "@tien-len/rules";
import { seededRandomInt } from "../../testing/prng";
import { shuffle } from "../shuffle";
import { chooseEasyMove } from "./easy";
import { botViewOf } from "./view";

const hand = (...texts: string[]): Card[] => texts.map(card);

/** Seat 0 to move with the given hand; seat 1 holds the table play (if any). */
function scenario(mine: Card[], table: Card[] | null, requiredCard: Card | null = null): GameState {
  const base = startFirstGame([mine, hand("4S"), hand("5S")]);
  return {
    ...base,
    whoseTurn: 0,
    requiredCard,
    isFirstGameFirstPlay: requiredCard !== null,
    table: table ? { seat: 1, cards: table, combo: classify(table) as ValidCombo } : null,
  };
}

const play = (...texts: string[]) => ({ type: "play", cards: hand(...texts) });

describe("chooseEasyMove", () => {
  it("leads with its smallest single", () => {
    expect(chooseEasyMove(botViewOf(scenario(hand("9H", "4S", "6C"), null), 0, [], false))).toEqual(
      play("4S"),
    );
  });

  it("leads with the required card on the first play", () => {
    const s = scenario(hand("3S", "3C", "4D", "5H"), null, card("3S"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual(play("3S"));
  });

  it("answers a single with the smallest higher single", () => {
    const s = scenario(hand("4S", "9H", "JC", "KD"), hand("8S"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual(play("9H"));
  });

  it("answers a pair with the smallest higher pair", () => {
    const s = scenario(hand("5S", "5C", "9S", "9D", "JC"), hand("4S", "4C"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual(play("5S", "5C"));
  });

  it("answers a straight with a straight of the same length", () => {
    const s = scenario(hand("4S", "5C", "6D", "7H", "8S", "KC"), hand("3S", "4C", "5D"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual(play("4S", "5C", "6D"));
  });

  it("passes when it cannot beat the table", () => {
    expect(chooseEasyMove(botViewOf(scenario(hand("4S", "6C"), hand("9S")), 0, [], false))).toEqual(
      { type: "pass" },
    );
  });

  it("never chops a 2 with a four of a kind", () => {
    const s = scenario(hand("5S", "5C", "5D", "5H"), hand("2D"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual({ type: "pass" });
  });

  it("never chops with a double straight", () => {
    const s = scenario(hand("3S", "3C", "4S", "4C", "5S", "5C"), hand("2H"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual({ type: "pass" });
  });

  it("never chops three 2s with 5 pairs in a row", () => {
    const five = ["4S", "4C", "5S", "5C", "6S", "6C", "7S", "7C", "8S", "8C"];
    const s = scenario(hand(...five), hand("2S", "2C", "2D"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual({ type: "pass" });
  });

  it("plays a higher 2 on a 2 (same type, not a chop)", () => {
    const s = scenario(hand("2H", "5S"), hand("2D"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual(play("2H"));
  });

  it("beats a four of a kind with a higher four of a kind", () => {
    const s = scenario(hand("9S", "9C", "9D", "9H"), hand("6S", "6C", "6D", "6H"));
    expect(chooseEasyMove(botViewOf(s, 0, [], false))).toEqual(play("9S", "9C", "9D", "9H"));
  });
});

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("chooseEasyMove property", () => {
  it("1,000 games with one random player and three easy bots never produce an illegal move", () => {
    for (let game = 0; game < 1000; game++) {
      const rand = mulberry32(game);
      const deck = shuffle(fullDeck(), seededRandomInt(game + 1));
      const hands = [0, 1, 2, 3].map((p) => deck.slice(p * 13, p * 13 + 13));
      let state = startFirstGame(hands);
      let steps = 0;

      while (!isGameOver(state)) {
        if (++steps > 1000) throw new Error(`Game ${game} did not finish`);
        const seat = state.whoseTurn;
        const mine = state.hands[seat] as Card[];
        let action;
        if (seat === 0) {
          // The "human": any legal play (chops included) or a pass, chosen at random.
          const plays = legalPlays(mine, state.table?.combo ?? null, state.requiredCard);
          const pass = state.table !== null && (plays.length === 0 || rand() < 0.3);
          action = pass
            ? ({ type: "pass", seat } as const)
            : ({
                type: "play",
                seat,
                cards: plays[Math.floor(rand() * plays.length)] as Card[],
              } as const);
        } else {
          action = { ...chooseEasyMove(botViewOf(state, seat, [], false)), seat } as never;
        }
        const result = applyAction(state, action);
        if (!result.ok) {
          throw new Error(
            `Game ${game}, seat ${seat}: ${JSON.stringify(action)} -> ${result.reason}`,
          );
        }
        state = result.state;
      }
      expect(state.finished).toHaveLength(4);
    }
  });
});
