import { type Card, compareCards } from "./cards";

export type ComboType = "single" | "pair" | "triple" | "four" | "straight" | "doubleStraight";

/** `length` is the number of cards (a 3-pair double straight has length 6). */
export interface ValidCombo {
  readonly type: ComboType;
  readonly length: number;
  readonly high: Card;
}
export type Combo = ValidCombo | { readonly type: "invalid" };

const INVALID: Combo = { type: "invalid" };
const TWO = 15;

const allSameRank = (cs: readonly Card[]) => cs.every((c) => c.rank === cs[0]?.rank);
const consecutive = (ranks: readonly number[]) =>
  ranks.every((r, i) => i === 0 || r === (ranks[i - 1] as number) + 1);

export function classify(input: readonly Card[]): Combo {
  const n = input.length;
  if (n === 0) return INVALID;
  const cards = [...input].sort(compareCards);
  const high = cards[n - 1] as Card;
  // The same physical card can't appear twice in one play.
  if (cards.some((c, i) => i > 0 && compareCards(c, cards[i - 1] as Card) === 0)) return INVALID;

  const ok = (type: ComboType): Combo => ({ type, length: n, high });

  if (allSameRank(cards)) {
    if (n === 1) return ok("single");
    if (n === 2) return ok("pair");
    if (n === 3) return ok("triple");
    if (n === 4) return ok("four");
    return INVALID;
  }
  if (cards.some((c) => c.rank === TWO)) return INVALID;

  if (n >= 3 && consecutive(cards.map((c) => c.rank))) return ok("straight");

  if (n >= 6 && n % 2 === 0) {
    const pairRanks: number[] = [];
    for (let i = 0; i < n; i += 2) {
      const a = cards[i] as Card;
      if (a.rank !== (cards[i + 1] as Card).rank) return INVALID;
      pairRanks.push(a.rank);
    }
    if (consecutive(pairRanks)) return ok("doubleStraight");
  }
  return INVALID;
}
