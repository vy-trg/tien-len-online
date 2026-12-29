import {
  applyAction,
  card,
  classify,
  fullDeck,
  isGameOver,
  startFirstGame,
  type Card,
  type GameState,
  type ValidCombo,
} from "@tien-len/rules";
import { seededRandomInt } from "../../testing/prng";
import { shuffle } from "../shuffle";
import { chooseEasyMove } from "./easy";
import { botViewOf, type BotView } from "./view";

export const hand = (...texts: string[]): Card[] => texts.map(card);

export const playOf = (...texts: string[]) => ({ type: "play", cards: hand(...texts) });

/** Seat 0 to move in a 4-seat game. Opponents hold 10 cards each unless `counts` says otherwise. */
export function viewWith(
  mine: Card[],
  opts: {
    table?: Card[];
    tableChop?: boolean;
    counts?: number[];
    played?: Card[];
    requiredCard?: Card | null;
  } = {},
): BotView {
  const table = opts.table ?? null;
  return {
    seat: 0,
    seats: 4,
    hand: mine,
    table: table
      ? { seat: 1, cards: table, combo: classify(table) as ValidCombo, chop: !!opts.tableChop }
      : null,
    passed: [],
    finished: [],
    left: [],
    cardCounts: [mine.length, ...(opts.counts ?? [10, 10, 10])],
    played: opts.played ?? [],
    requiredCard: opts.requiredCard ?? null,
    levels: [null, null, null, null],
  };
}

/** Seeded mid-game positions: deals, then plays easy moves for a while. */
export function randomPositions(count: number, seats = 4): { state: GameState; view: BotView }[] {
  const out: { state: GameState; view: BotView }[] = [];
  for (let i = 0; out.length < count; i++) {
    const rand = seededRandomInt(900 + i);
    const deck = shuffle(fullDeck(), rand);
    let state = startFirstGame(
      Array.from({ length: seats }, (_, p) => deck.slice(p * 13, p * 13 + 13)),
    );
    const played: Card[] = [];
    const steps = rand(40);
    for (let s = 0; s < steps && !isGameOver(state); s++) {
      const seat = state.whoseTurn;
      const move = chooseEasyMove(botViewOf(state, seat, played, false));
      const r = applyAction(state, { ...move, seat });
      if (!r.ok) throw new Error(r.reason);
      if (move.type === "play") played.push(...move.cards);
      state = r.state;
    }
    if (!isGameOver(state)) {
      out.push({ state, view: botViewOf(state, state.whoseTurn, played, false) });
    }
  }
  return out;
}
