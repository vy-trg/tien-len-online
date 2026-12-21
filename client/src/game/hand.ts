import {
  beats,
  cardValue,
  classify,
  nextSeat,
  playableCards,
  type Card,
  type ValidCombo,
} from "@tien-len/rules";
import type { MessageKey, Params } from "../i18n";
import type { PlayerView, StateView } from "../protocol";

/** From this many cards on, a narrow screen shows the hand in two rows so cards stay tappable. */
export const TWO_ROW_MIN_CARDS = 8;

export const sortHand = (hand: readonly Card[]): Card[] =>
  [...hand].sort((a, b) => cardValue(a) - cardValue(b));

const RANK_FILE: Record<number, string> = { 11: "J", 12: "Q", 13: "K", 14: "A", 15: "2" };
const SUIT_FILE = ["S", "C", "D", "H"];

/** Where the card art lives, e.g. /cards/10H.svg (see scripts/fetch-cards.ts). */
export const cardFile = (card: Card): string =>
  `/cards/${RANK_FILE[card.rank] ?? card.rank}${SUIT_FILE[card.suit]}.svg`;

export const twoRowsNeeded = (count: number, narrow: boolean): boolean =>
  narrow && count >= TWO_ROW_MIN_CARDS;

/** One row, or two: the lower half first, the first row taking the extra card. */
export function splitRows(sorted: readonly Card[], narrow: boolean): Card[][] {
  if (!twoRowsNeeded(sorted.length, narrow)) return [[...sorted]];
  const firstRow = Math.ceil(sorted.length / 2);
  return [sorted.slice(0, firstRow), sorted.slice(firstRow)];
}

export const tableCombo = (view: StateView): ValidCombo | null => {
  if (!view.table) return null;
  const combo = classify(view.table.cards);
  return combo.type === "invalid" ? null : combo;
};

/**
 * Values (cardValue) of the cards that can be part of a legal play right now. Null means "do not
 * dim anything": it is not my turn, or I passed and must wait for the next round.
 */
export function playableValues(view: StateView): Set<number> | null {
  const myTurn =
    view.phase === "playing" && view.whoseTurn === view.seat && !view.passed.includes(view.seat);
  if (!myTurn) return null;
  return playableCards(view.hand, tableCombo(view), view.requiredCard);
}

export type Selection =
  { kind: "none" } | { kind: "invalid" } | { kind: "valid"; combo: ValidCombo; chop: boolean };

/** What the selected cards are. A chop is a combo that beats the table with a different shape. */
export function describeSelection(selected: readonly Card[], table: ValidCombo | null): Selection {
  if (selected.length === 0) return { kind: "none" };
  const combo = classify(selected);
  if (combo.type === "invalid") return { kind: "invalid" };
  const differentShape =
    table !== null && (combo.type !== table.type || combo.length !== table.length);
  return { kind: "valid", combo, chop: differentShape && beats(table, combo) };
}

export function reconcileSelection(
  selected: ReadonlySet<number>,
  hand: readonly Card[],
): Set<number> {
  const inHand = new Set(hand.map(cardValue));
  return new Set([...selected].filter((v) => inHand.has(v)));
}

type Translate = (key: MessageKey, params?: Params) => string;

export function comboLabel(t: Translate, combo: ValidCombo, chop: boolean): string {
  let label = t(`combo.${combo.type}` as MessageKey);
  if (combo.type === "straight") label += ` (${t("table.cardsMany", { count: combo.length })})`;
  if (combo.type === "doubleStraight")
    label += ` (${t("combo.pairs", { count: combo.length / 2 })})`;
  return chop ? `${label} · ${t("combo.chop")}` : label;
}

/**
 * The other players in on-screen order, left to right. Turns run counter-clockwise, so the player
 * who moves right after me sits on my right.
 */
export function opponentsLeftToRight(players: readonly PlayerView[], seat: number): PlayerView[] {
  const turnOrder: PlayerView[] = [];
  let next = nextSeat(seat, players.length);
  while (next !== seat) {
    const player = players.find((p) => p.seat === next);
    if (player) turnOrder.push(player);
    next = nextSeat(next, players.length);
  }
  return turnOrder.reverse();
}
