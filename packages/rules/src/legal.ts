import { type Card, cardValue, compareCards } from "./cards";
import { beats } from "./beats";
import { classify, type ValidCombo } from "./combos";

const ACE = 14;

/** All k-sized subsets of `items`, in order. */
function choose<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  items.forEach((item, i) => {
    for (const rest of choose(items.slice(i + 1), k - 1)) out.push([item, ...rest]);
  });
  return out;
}

/** Every way to pick one option from each group. */
function product<T>(groups: readonly (readonly T[])[]): T[][] {
  return groups.reduce<T[][]>(
    (acc, group) => acc.flatMap((prefix) => group.map((item) => [...prefix, item])),
    [[]],
  );
}

/** Every valid combination in the hand, ignoring the table. */
function allCombos(hand: readonly Card[]): Card[][] {
  const byRank = new Map<number, Card[]>();
  for (const c of hand) byRank.set(c.rank, [...(byRank.get(c.rank) ?? []), c]);
  const group = (rank: number) => byRank.get(rank) ?? [];

  const out: Card[][] = [];
  for (const cards of byRank.values()) {
    for (let size = 1; size <= cards.length; size++) out.push(...choose(cards, size));
  }

  // Runs never include a 2 (rank 15).
  for (let start = 3; start <= ACE; start++) {
    for (let end = start; end <= ACE && group(end).length > 0; end++) {
      const ranks = Array.from({ length: end - start + 1 }, (_, i) => start + i);
      if (ranks.length >= 3) out.push(...product(ranks.map(group)));
      if (ranks.length >= 3 && ranks.every((r) => group(r).length >= 2)) {
        out.push(...product(ranks.map((r) => choose(group(r), 2))).map((pairs) => pairs.flat()));
      }
    }
  }
  return out.map((cards) => [...cards].sort(compareCards));
}

const sum = (cards: readonly Card[]) => cards.reduce((n, c) => n + cardValue(c), 0);

/**
 * Every play the hand could legally make now, smallest first (by length, then highest card,
 * then total value). `table` is the combo to beat (null when leading); `required` is the card
 * the first play of the first game must include.
 */
export function legalPlays(
  hand: readonly Card[],
  table: ValidCombo | null,
  required: Card | null,
): Card[][] {
  const plays = allCombos(hand).filter((cards) => {
    if (required && !cards.some((c) => cardValue(c) === cardValue(required))) return false;
    return !table || beats(table, classify(cards));
  });
  return plays.sort(
    (a, b) =>
      a.length - b.length ||
      compareCards(a[a.length - 1] as Card, b[b.length - 1] as Card) ||
      sum(a) - sum(b),
  );
}

/** Values (see cardValue) of every card that belongs to at least one legal play. */
export function playableCards(
  hand: readonly Card[],
  table: ValidCombo | null,
  required: Card | null,
): Set<number> {
  return new Set(legalPlays(hand, table, required).flatMap((p) => p.map(cardValue)));
}
