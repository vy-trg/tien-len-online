/** 3..10 are face value, 11=J, 12=Q, 13=K, 14=A, 15=2 (the highest rank). */
export type Rank = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;
/** spades < clubs < diamonds < hearts */
export type Suit = 0 | 1 | 2 | 3;

export interface Card {
  readonly rank: Rank;
  readonly suit: Suit;
}

export const SPADES: Suit = 0;
export const CLUBS: Suit = 1;
export const DIAMONDS: Suit = 2;
export const HEARTS: Suit = 3;

export const cardValue = (c: Card): number => c.rank * 4 + c.suit;

export const compareCards = (a: Card, b: Card): number => cardValue(a) - cardValue(b);

const RANKS: Rank[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const SUITS: Suit[] = [0, 1, 2, 3];

export function fullDeck(): Card[] {
  return RANKS.flatMap((rank) => SUITS.map((suit) => ({ rank, suit })));
}

const RANK_NAMES: Record<string, Rank> = {
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
  "2": 15,
};
const SUIT_NAMES: Record<string, Suit> = { S: 0, C: 1, D: 2, H: 3 };

/** Test-friendly parser: card("3S"), card("10H"), card("2H"). Throws on bad input. */
export function card(text: string): Card {
  const rank = RANK_NAMES[text.slice(0, -1)];
  const suit = SUIT_NAMES[text.slice(-1)];
  if (rank === undefined || suit === undefined) throw new Error(`Bad card: "${text}"`);
  return { rank, suit };
}
