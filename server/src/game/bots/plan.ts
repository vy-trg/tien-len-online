import { cardValue, classify, compareCards, type Card, type ValidCombo } from "@tien-len/rules";

const TWO = 15;
const ACE = 14;

export interface Group {
  readonly cards: Card[];
  readonly combo: ValidCombo;
}

/**
 * Splits a hand into as few plays as possible. Works on bitmasks of the sorted hand and
 * remembers every sub-hand it solves, so cost() of "the hand minus some play" is cheap.
 */
export class Planner {
  readonly hand: Card[];
  readonly full: number;
  private readonly index = new Map<number, number>();
  /** Positions in `hand` of each rank's cards. */
  private readonly byRank: number[][] = Array.from({ length: TWO + 1 }, () => []);
  private readonly memo: Int8Array;
  private readonly choice: Int32Array;

  constructor(hand: readonly Card[]) {
    this.hand = [...hand].sort(compareCards);
    this.hand.forEach((c, i) => {
      this.index.set(cardValue(c), i);
      this.byRank[c.rank]?.push(i);
    });
    this.full = (1 << this.hand.length) - 1;
    this.memo = new Int8Array(1 << this.hand.length).fill(-1);
    this.choice = new Int32Array(1 << this.hand.length);
  }

  maskOf(cards: readonly Card[]): number {
    return cards.reduce((m, c) => m | (1 << (this.index.get(cardValue(c)) as number)), 0);
  }

  cardsOf(mask: number): Card[] {
    return this.hand.filter((_, i) => mask & (1 << i));
  }

  /** Fewest plays that empty the sub-hand `mask`. */
  cost(mask: number = this.full): number {
    if (mask === 0) return 0;
    const known = this.memo[mask] as number;
    if (known >= 0) return known;
    let best = 99;
    let bestGroup = 0;
    // Candidates come biggest first, so ties keep cards together.
    for (const g of this.groupsWithLowest(mask)) {
      const c = 1 + this.cost(mask & ~g);
      if (c < best) {
        best = c;
        bestGroup = g;
      }
    }
    this.memo[mask] = best;
    this.choice[mask] = bestGroup;
    return best;
  }

  /** The plays of the best split of `mask`, lowest first. */
  plan(mask: number = this.full): Group[] {
    return this.planMasks(mask).map((g) => {
      const cards = this.cardsOf(g);
      return { cards, combo: classify(cards) as ValidCombo };
    });
  }

  /** The same plays as plan(), as bitmasks. */
  planMasks(mask: number): number[] {
    const out: number[] = [];
    for (let m = mask; m !== 0;) {
      this.cost(m);
      const g = this.choice[m] as number;
      out.push(g);
      m &= ~g;
    }
    return out;
  }

  /** Every play inside `mask` that contains its lowest card, biggest first. */
  private groupsWithLowest(mask: number): number[] {
    const low = 31 - Math.clz32(mask & -mask);
    const lowCard = this.hand[low] as Card;
    const at = (rank: number) => (this.byRank[rank] as number[]).filter((i) => mask & (1 << i));
    const out: number[] = [];

    const same = at(lowCard.rank).filter((i) => i !== low);
    for (let sub = 0; sub < 1 << same.length; sub++) {
      out.push(same.reduce((m, i, k) => (sub & (1 << k) ? m | (1 << i) : m), 1 << low));
    }

    if (lowCard.rank !== TWO) {
      let run = 1 << low;
      for (let r = lowCard.rank + 1, n = 2; r <= ACE; r++, n++) {
        const next = at(r)[0];
        if (next === undefined) break;
        run |= 1 << next;
        if (n >= 3) out.push(run);
      }
      const partner = same[0];
      if (partner !== undefined) {
        let pairs = (1 << low) | (1 << partner);
        for (let r = lowCard.rank + 1, n = 2; r <= ACE; r++, n++) {
          const [a, b] = at(r);
          if (a === undefined || b === undefined) break;
          pairs |= (1 << a) | (1 << b);
          if (n >= 3) out.push(pairs);
        }
      }
    }
    const bits = (m: number) => {
      let n = 0;
      for (let x = m; x; x &= x - 1) n++;
      return n;
    };
    return out.sort((a, b) => bits(b) - bits(a));
  }
}
