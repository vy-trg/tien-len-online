import { card, classify, type Card, type ValidCombo } from "@tien-len/rules";
import type { BotView } from "./view";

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
    cardCounts: [mine.length, ...(opts.counts ?? [10, 10, 10])],
    played: opts.played ?? [],
    requiredCard: opts.requiredCard ?? null,
  };
}
