import {
  cardValue,
  classify,
  isChop,
  legalPlays,
  nextSeat,
  playableCards,
  type Card,
  type ValidCombo,
} from "@tien-len/rules";
import type { MessageKey, Params } from "../i18n";
import type { PlayerView, StateView } from "../protocol";

export const sortHand = (hand: readonly Card[]): Card[] =>
  [...hand].sort((a, b) => cardValue(a) - cardValue(b));

const RANK_LETTER: Record<number, string> = { 11: "J", 12: "Q", 13: "K", 14: "A", 15: "2" };
const SUIT_FILE = ["S", "C", "D", "H"];

export const rankText = (rank: number): string => RANK_LETTER[rank] ?? String(rank);

/** U+FE0E asks for the plain glyph; without it iOS draws hearts and the others as emoji. */
export const suitSymbol = (suit: number): string => `${"♠♣♦♥"[suit]}\uFE0E`;

export const shortCard = (card: Card): string => rankText(card.rank) + suitSymbol(card.suit);

/** Where the card art lives, e.g. /cards/10H.svg (see scripts/fetch-cards.ts). */
export const cardFile = (card: Card): string =>
  `/cards/${rankText(card.rank)}${SUIT_FILE[card.suit]}.svg`;

/** Height of a card image for each px of its width, rounded up. */
export const CARD_RATIO = 1.5;

const RANK_GAP = 8;
/** When cards overlap, equal ranks sit this much closer together than different ranks. */
const SAME_RANK = 0.75;
/** Overlapping cards show at least this much (WCAG 2.2 target size) if the width allows it. */
const MIN_TARGET = 24;

/** Card sizes for a container of this width. Phone: 13 cards each show MIN_TARGET. Wide: the largest that shows 13 cards side by side. */
export function cardWidths(width: number): { hand: number; table: number } {
  if (width < 676) {
    return { hand: Math.min(72, Math.max(56, width - 12 * MIN_TARGET)), table: 84 };
  }
  const thirteenFit = Math.floor((width - 12 * RANK_GAP) / 13);
  return { hand: Math.min(100, Math.max(76, thirteenFit)), table: 110 };
}

/** Above the hand for a selected card, and below for the dot of a playable one (see .hand). */
const LIFT_ROOM = 32;

/**
 * Card sizes in a running game, where the layout gives a height as well. On wide screens the cards
 * of a full hand overlap by almost half, to be larger than side by side.
 */
export function tableCardWidths(width: number, height: number): { hand: number; played: number } {
  const hand = width < 676 ? cardWidths(width).hand : width / 7.6;
  return {
    hand: Math.floor(Math.min(hand, (height - LIFT_ROOM) / CARD_RATIO)),
    played: Math.floor(Math.min(width * 0.4, height / CARD_RATIO)),
  };
}

export interface PlacedCard {
  card: Card;
  /** Distance to the previous card in px; negative when they overlap. */
  offset: number;
}

/**
 * Puts sorted cards in one row that never exceeds `width`: side by side with a gap between ranks
 * if they fit, overlapping otherwise.
 */
export function placeCards(
  sorted: readonly Card[],
  width: number,
  cardWidth: number,
): PlacedCard[] {
  const isNewRank = (i: number) => sorted[i]?.rank !== sorted[i - 1]?.rank;
  const ranks = sorted.filter((_, i) => i > 0 && isNewRank(i)).length;
  const same = Math.max(0, sorted.length - 1 - ranks);
  const room = width - cardWidth;
  const minStep = Math.min(MIN_TARGET, room / (sorted.length - 1));
  const closeStep = Math.max(minStep, (SAME_RANK * room) / (ranks + same * SAME_RANK));
  const rankStep = Math.min(cardWidth + RANK_GAP, (room - same * closeStep) / ranks);
  const sameStep = Math.min(
    cardWidth,
    same ? (room - (ranks && ranks * rankStep)) / same : cardWidth,
  );
  return sorted.map((card, i) => ({
    card,
    offset: i === 0 ? 0 : (isNewRank(i) ? rankStep : sameStep) - cardWidth,
  }));
}

export const tableCombo = (view: StateView): ValidCombo | null => {
  if (!view.table) return null;
  const combo = classify(view.table.cards);
  return combo.type === "invalid" ? null : combo;
};

const canAct = (view: StateView): boolean =>
  view.phase === "playing" && view.whoseTurn === view.seat && !view.passed.includes(view.seat);

/**
 * Values (cardValue) of the cards that can be part of a legal play right now. Null when it is not
 * my turn, or I passed and must wait for the next round.
 */
export function playableValues(view: StateView): Set<number> | null {
  if (!canAct(view)) return null;
  return playableCards(view.hand, tableCombo(view), view.requiredCard);
}

const sameCards = (a: readonly Card[], b: readonly Card[]) =>
  a.length === b.length && a.every((c) => b.some((d) => cardValue(c) === cardValue(d)));

export const isLegalSelection = (view: StateView, selected: readonly Card[]): boolean =>
  canAct(view) &&
  legalPlays(view.hand, tableCombo(view), view.requiredCard).some((p) => sameCards(p, selected));

export function reconcileSelection(
  selected: ReadonlySet<number>,
  hand: readonly Card[],
): Set<number> {
  const inHand = new Set(hand.map(cardValue));
  return new Set([...selected].filter((v) => inHand.has(v)));
}

export type Translate = (key: MessageKey, params?: Params) => string;

/** Straights and double straights are named by their lowest and highest rank. */
function comboParams(combo: ValidCombo): Params {
  const ranks = combo.type === "doubleStraight" ? combo.length / 2 : combo.length;
  return {
    card: shortCard(combo.high),
    rank: rankText(combo.high.rank),
    low: rankText(combo.high.rank - ranks + 1),
    count: ranks,
  };
}

/** "Pair of 9s", "Straight 3–6", with "· Chop" when it is one. */
export function comboLabel(t: Translate, combo: ValidCombo, chop: boolean): string {
  const label = t(`combo.${combo.type}` as MessageKey, comboParams(combo));
  return chop ? `${label} · ${t("combo.chop")}` : label;
}

const TWO = 15;
const HEARTS = 3;

/** What beats one, two or three 2s. Nothing of the same kind beats a play with the 2 of hearts. */
function neededOnTwos(t: Translate, { type, high }: ValidCombo): string | null {
  if (high.rank !== TWO) return null;
  if (type === "single") return t(high.suit === HEARTS ? "need.two.chop" : "need.two");
  if (type === "pair") return t(high.suit === HEARTS ? "need.pairOfTwos.chop" : "need.pairOfTwos");
  return type === "triple" ? t("need.tripleOfTwos") : null;
}

/** What the selected cards are and, on my turn, why they cannot be played. */
export function selectionHint(t: Translate, view: StateView, selected: readonly Card[]): string {
  const { requiredCard } = view;
  const needsRequired = requiredCard && t("table.hintRequired", { card: shortCard(requiredCard) });
  if (selected.length === 0) return needsRequired ?? t("table.selectedNone");

  const combo = classify(selected);
  if (combo.type === "invalid") return t("table.selectedInvalid");
  const table = tableCombo(view);
  const label = comboLabel(t, combo, isChop(table, view.table?.chop ?? false, combo));
  if (!canAct(view) || isLegalSelection(view, selected)) return label;
  if (needsRequired && !selected.some((c) => cardValue(c) === cardValue(requiredCard as Card))) {
    return `${label} · ${needsRequired}`;
  }
  if (!table) return label;
  const onTwos = neededOnTwos(t, table);
  if (onTwos) return `${label} · ${onTwos}`;
  const needed = t(`need.${table.type}` as MessageKey, comboParams(table));
  // "Higher than the pair of 8s" would be confusing for another pair of 8s: the suit decides.
  const suitDecides =
    table.type !== "single" &&
    combo.type === table.type &&
    combo.length === table.length &&
    combo.high.rank === table.high.rank;
  const high = suitDecides ? ` ${t("need.high", { card: shortCard(table.high) })}` : "";
  return `${label} · ${needed}${high}`;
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
