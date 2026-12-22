import { classify, compareCards, isChop, legalPlays, type Card } from "@tien-len/rules";
import type { BotMove } from "./easy";
import { Planner, type Group } from "./plan";
import type { BotView } from "./view";

const TWO = 15;

export const highOf = (cards: readonly Card[]): Card =>
  [...cards].sort(compareCards)[cards.length - 1] as Card;

/** Fewest cards held by an opponent still playing. */
export function closestOpponent(view: BotView): number {
  const counts = view.cardCounts.filter(
    (n, s) => s !== view.seat && !view.finished.includes(s) && n > 0,
  );
  return Math.min(99, ...counts);
}

/** What medium and hard both need to judge a play. */
export interface Analysis {
  readonly view: BotView;
  readonly planner: Planner;
  readonly plan: Group[];
  readonly legal: Card[][];
  /** An opponent has 3 or fewer cards. */
  readonly danger: boolean;
  /** Plays left after this one, if the rest is split as well as possible. */
  after(cards: readonly Card[]): number;
  /** The play is one group of the plan (taking it does not cost an extra play later). */
  keepsPlan(cards: readonly Card[]): boolean;
  /** The play takes cards out of a planned straight or double straight without being it. */
  breaksRun(cards: readonly Card[]): boolean;
  /** 2s and combos that can chop are kept for later... */
  isPower(cards: readonly Card[]): boolean;
  /** ...unless an opponent is about to finish, or the bot is about to. */
  mayUsePower(cards: readonly Card[]): boolean;
}

export function analyse(view: BotView): Analysis {
  const planner = new Planner(view.hand);
  const plan = planner.plan();
  const base = planner.cost();
  const legal = legalPlays(view.hand, view.table?.combo ?? null, view.requiredCard);
  const danger = closestOpponent(view) <= 3;
  const after = (cards: readonly Card[]) => planner.cost(planner.full & ~planner.maskOf(cards));
  return {
    view,
    planner,
    plan,
    legal,
    danger,
    after,
    keepsPlan: (cards) => after(cards) === base - 1,
    breaksRun(cards) {
      const m = planner.maskOf(cards);
      return plan.some((g) => {
        if (g.combo.type !== "straight" && g.combo.type !== "doubleStraight") return false;
        const gm = planner.maskOf(g.cards);
        return (gm & m) !== 0 && gm !== m;
      });
    },
    isPower(cards) {
      const combo = classify(cards);
      if (combo.type === "four" || combo.type === "doubleStraight") return true;
      if (
        view.table &&
        combo.type !== "invalid" &&
        isChop(view.table.combo, view.table.chop, combo)
      ) {
        return true;
      }
      return cards.some((c) => c.rank === TWO);
    },
    mayUsePower: (cards) => danger || after(cards) <= 1,
  };
}

const play = (cards: readonly Card[]): BotMove => ({ type: "play", cards: [...cards] });

/** Longest first, then highest: the plays opponents with few cards are least able to answer. */
export const strongestFirst = (a: readonly Card[], b: readonly Card[]) =>
  b.length - a.length || compareCards(highOf(b), highOf(a));

export function mediumLead(a: Analysis): BotMove {
  const { view, legal, plan } = a;
  if (view.requiredCard) {
    // Every legal play has the required card: take the one that keeps the plan best.
    const best = [...legal].sort((x, y) => a.after(x) - a.after(y))[0];
    return play(best as Card[]);
  }
  const usable = plan.filter((g) => !a.isPower(g.cards));
  const groups = (usable.length > 0 ? usable : plan).map((g) => g.cards);
  if (a.danger) return play([...groups].sort(strongestFirst)[0] as Card[]);
  return play(groups[0] as Card[]);
}

export function mediumAnswer(a: Analysis): BotMove {
  const options = a.legal.filter((p) => !a.isPower(p) || a.mayUsePower(p));
  if (options.length === 0) return { type: "pass" };
  if (a.danger) {
    const strongest = [...options].sort((x, y) => compareCards(highOf(y), highOf(x)))[0];
    return play(strongest as Card[]);
  }
  const kept = options.find(a.keepsPlan);
  if (kept) return play(kept);
  const base = a.planner.cost();
  const cheap = options
    .filter((p) => !a.breaksRun(p) && a.after(p) <= base)
    .sort((x, y) => a.after(x) - a.after(y))[0];
  return cheap ? play(cheap) : { type: "pass" };
}

export const finishingPlay = (a: Analysis): Card[] | undefined =>
  a.legal.find((p) => p.length === a.view.hand.length);

/**
 * Medium bot: plans its hand into as few plays as possible and plays along that plan; keeps 2s
 * and chop combos for when an opponent is about to finish (or it is); turns aggressive when an
 * opponent has 3 or fewer cards. Pure: the move depends only on the view.
 */
export function chooseMediumMove(view: BotView): BotMove {
  const a = analyse(view);
  const finish = finishingPlay(a);
  if (finish) return play(finish);
  return view.table ? mediumAnswer(a) : mediumLead(a);
}
