import {
  cardValue,
  classify,
  compareCards,
  fullDeck,
  legalPlays,
  type Card,
  type ValidCombo,
} from "@tien-len/rules";
import type { BotMove } from "./easy";
import { analyse, finishingPlay, highOf, mediumAnswer, mediumLead, type Analysis } from "./medium";
import type { BotView } from "./view";

const TWO = 15;
const ACE = 14;
const BUDGET_MS = 40;

/** Cards nobody has seen yet: not in the bot's hand and not played. They are in other hands. */
export function unseenCards(view: BotView): Card[] {
  const known = new Set([...view.hand, ...view.played].map(cardValue));
  return fullDeck().filter((c) => !known.has(cardValue(c)));
}

/** Suits still unseen at each rank. */
function bySuit(unseen: readonly Card[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const c of unseen) out.set(c.rank, [...(out.get(c.rank) ?? []), c.suit]);
  return out;
}

/**
 * Could some combination of unseen cards (at most `maxLen` of them, the biggest hand left)
 * beat `combo`? Chops count too.
 */
export function canBeBeaten(combo: ValidCombo, unseen: readonly Card[], maxLen: number): boolean {
  const ranks = bySuit(unseen);
  const count = (r: number) => ranks.get(r)?.length ?? 0;
  const topSuit = (r: number) => Math.max(-1, ...(ranks.get(r) ?? []));
  const { high } = combo;
  const higherAt = (r: number, need: number) =>
    count(r) >= need && (r > high.rank || (r === high.rank && topSuit(r) > high.suit));

  /** A run of `len` ranks with `need` unseen cards each, whose top beats `high` if `mustBeat`. */
  const run = (len: number, need: number, mustBeat: boolean) => {
    if (len * need > maxLen) return false;
    for (let end = 3 + len - 1; end <= ACE; end++) {
      if (mustBeat && !higherAt(end, need)) continue;
      let ok = true;
      for (let r = end - len + 1; r <= end && ok; r++) ok = count(r) >= need;
      if (ok) return true;
    }
    return false;
  };
  const anyFour = () => maxLen >= 4 && [...ranks.values()].some((s) => s.length === 4);
  const doubleRun = (pairs: number) => run(pairs, 2, false);

  const sameKind = (() => {
    switch (combo.type) {
      case "single":
        return unseen.some((c) => compareCards(c, high) > 0);
      case "pair":
      case "triple":
      case "four": {
        const need = combo.length;
        if (need > maxLen) return false;
        for (let r = high.rank; r <= TWO; r++) if (higherAt(r, need)) return true;
        return false;
      }
      case "straight":
        return run(combo.length, 1, true);
      case "doubleStraight":
        return run(combo.length / 2, 2, true);
    }
  })();
  if (sameKind) return true;

  // Chops (see docs/rules.md).
  const onTwo = high.rank === TWO;
  if (combo.type === "single" && onTwo) return anyFour() || doubleRun(3);
  if (combo.type === "pair" && onTwo) return doubleRun(4);
  if (combo.type === "four") return doubleRun(4);
  if (combo.type === "doubleStraight" && combo.length === 6) return anyFour() || doubleRun(4);
  if (combo.type === "doubleStraight") return doubleRun(combo.length / 2 + 1);
  return false;
}

export interface RoundsPlan {
  /** Rounds still needed to empty the hand: one more for every weak group but the last. */
  readonly rounds: number;
  /** Groups in playing order. */
  readonly order: Card[][];
}

/**
 * Searches every split of a small hand (5 cards or fewer) for the one that finishes in the
 * fewest rounds. A boss play (nothing unseen beats it) wins its round, so the bot leads again;
 * a weak play hands the lead away. Stops at `deadline` (performance.now() time) with the best so far.
 */
export function fewestRounds(
  hand: readonly Card[],
  unseen: readonly Card[],
  maxLen: number,
  deadline: number,
): RoundsPlan {
  let best: { score: number; groups: Card[][] } | null = null;
  const isBoss = (g: Card[]) => !canBeBeaten(classify(g) as ValidCombo, unseen, maxLen);

  const search = (left: Card[], groups: Card[][]) => {
    if (best && performance.now() > deadline) return;
    if (left.length === 0) {
      const weak = groups.filter((g) => !isBoss(g)).length;
      const score = Math.max(weak, 1) * 100 + groups.length;
      if (!best || score < best.score) best = { score, groups: [...groups] };
      return;
    }
    const lowest = left[0] as Card;
    for (const g of legalPlays(left, null, null)) {
      if (!g.some((c) => cardValue(c) === cardValue(lowest))) continue;
      const used = new Set(g.map(cardValue));
      search(
        left.filter((c) => !used.has(cardValue(c))),
        [...groups, g],
      );
    }
  };
  search([...hand].sort(compareCards), []);
  const groups = (best as { groups: Card[][] } | null)?.groups ?? [];
  const bosses = groups.filter(isBoss);
  const weak = groups.filter((g) => !isBoss(g)).sort((a, b) => compareCards(highOf(a), highOf(b)));
  // With two or more weak groups, lead weak ones first and keep the bosses to win the lead back;
  // with one, play the bosses and finish with it.
  const order =
    weak.length >= 2 ? [...weak.slice(0, -1), ...bosses, ...weak.slice(-1)] : [...bosses, ...weak];
  return { rounds: Math.max(weak.length, 1), order };
}

const play = (cards: readonly Card[]): BotMove => ({ type: "play", cards: [...cards] });
const same = (a: readonly Card[], b: readonly Card[]) =>
  a.length === b.length && a.every((c) => b.some((d) => cardValue(d) === cardValue(c)));

/**
 * Hard bot: the medium bot plus card counting. It knows which cards are still unseen, prefers
 * boss plays to win rounds and lead again, and with 5 or fewer cards searches its own possible
 * splits for the order that finishes in the fewest rounds.
 */
export function chooseHardMove(view: BotView): BotMove {
  const deadline = performance.now() + BUDGET_MS;
  const a = analyse(view);
  const finish = finishingPlay(a);
  if (finish) return play(finish);

  const unseen = unseenCards(view);
  const maxLen = Math.max(
    0,
    ...view.cardCounts.filter((_, s) => s !== view.seat && !view.finished.includes(s)),
  );
  const isBoss = (cards: readonly Card[]) =>
    !canBeBeaten(classify(cards) as ValidCombo, unseen, maxLen);

  if (view.hand.length <= 5 && !view.requiredCard) {
    const { order } = fewestRounds(view.hand, unseen, maxLen, deadline);
    if (!view.table && order[0]) return play(order[0]);
    const playable = order.filter((g) => a.legal.some((p) => same(p, g)));
    const boss = playable.find(isBoss);
    if (boss) return play(boss);
  }
  return view.table ? hardAnswer(a, isBoss) : hardLead(a, isBoss);
}

function hardLead(a: Analysis, isBoss: (cards: readonly Card[]) => boolean): BotMove {
  if (a.view.requiredCard) return mediumLead(a);
  const groups = a.plan.map((g) => g.cards);
  const bosses = groups.filter(isBoss);
  const weak = groups.filter((g) => !isBoss(g));
  // Only one weak group left: take every round with bosses, then finish with it.
  if (bosses.length > 0 && weak.length <= 1) return play(bosses[0] as Card[]);
  // Otherwise lead weak groups and keep the bosses to win the lead back.
  if (!a.danger && weak.length > 0) {
    const usable = weak.filter((g) => !a.isPower(g));
    return play((usable[0] ?? weak[0]) as Card[]);
  }
  return mediumLead(a);
}

function hardAnswer(a: Analysis, isBoss: (cards: readonly Card[]) => boolean): BotMove {
  const boss = a.legal.find(
    (p) => isBoss(p) && a.keepsPlan(p) && (!a.isPower(p) || a.mayUsePower(p)),
  );
  if (boss) return play(boss);
  return mediumAnswer(a);
}
