import { classify, compareCards, isChop, type Card } from "@tien-len/rules";
import { seededRandomInt } from "../prng";
import { cryptoRandomInt, type RandomInt } from "../shuffle";
import type { BotMove } from "./easy";
import { analyse, finishingPlay, highOf, mediumAnswer, mediumLead, type Analysis } from "./medium";
import { finishingPlace, playerOf } from "./rollout";
import { sampleHands, unseenCards } from "./sample";
import type { BotView } from "./view";

export const MAX_CANDIDATES = 12;
/** Points for finishing 1st, 2nd, 3rd and 4th. */
const SCORES = [3, 1, -1, -3];

export interface ThinkOptions {
  /** Deals the guessed hands. Must have nothing to do with the real shuffle. */
  readonly rand: RandomInt;
  readonly maxSamples: number;
  readonly budgetMs: number;
  /** Clock in ms, for the budget. */
  readonly now: () => number;
}

const inGame = (): ThinkOptions => ({
  rand: seededRandomInt(cryptoRandomInt(2 ** 32)),
  maxSamples: 200,
  budgetMs: 40,
  now: () => performance.now(),
});

const play = (cards: readonly Card[]): BotMove => ({ type: "play", cards: [...cards] });

/** The moves worth thinking about, medium's own choice first. */
export function candidateMoves(a: Analysis): BotMove[] {
  const { view, legal, plan } = a;
  const { table } = view;
  const medium = table ? mediumAnswer(a) : mediumLead(a);

  const byCost = [...legal].sort((x, y) => a.after(x) - a.after(y));
  const strongest = [...legal].sort((x, y) => compareCards(highOf(y), highOf(x))).slice(0, 1);
  const chops = legal.filter((p) => {
    const combo = classify(p);
    return table && combo.type !== "invalid" && isChop(table.combo, table.chop, combo);
  });
  const planned = plan
    .map((g) => g.cards)
    .filter((g) => legal.some((p) => a.planner.maskOf(p) === a.planner.maskOf(g)));

  const plays = new Map<number, Card[]>();
  const wanted = [...(medium.type === "play" ? [medium.cards] : []), ...strongest, ...chops];
  for (const cards of [...wanted, ...planned, ...byCost]) plays.set(a.planner.maskOf(cards), cards);
  const moves = [...plays.values()].map(play);
  if (!table) return moves.slice(0, MAX_CANDIDATES);
  const pass: BotMove = { type: "pass" };
  const kept = moves.slice(0, MAX_CANDIDATES - 1);
  return medium.type === "pass" ? [pass, ...kept] : [...kept, pass];
}

/**
 * Hard bot: guesses the hidden hands many times, plays every candidate move to the end of the
 * game on each guess (easy bots play on like easy, everyone else like medium), and picks the
 * move with the best average finish. It sees only its BotView, so the guesses are all it knows of other hands.
 */
export function chooseHardMove(view: BotView, options: ThinkOptions = inGame()): BotMove {
  const deadline = options.now() + options.budgetMs;
  const a = analyse(view);
  const finish = finishingPlay(a);
  if (finish) return play(finish);
  const moves = candidateMoves(a);
  if (a.legal.length === 0 || moves.length === 1) return moves[0] as BotMove;

  const position = { ...view, whoseTurn: view.seat };
  const me = playerOf(view.hand);
  const firsts = moves.map((m) => (m.type === "play" ? me.planner.maskOf(m.cards) : 0));
  const unseen = unseenCards(view);
  const totals = moves.map(() => 0);
  // Every move is tried on the same guesses, so a lucky deal favours none of them.
  for (let n = 0; n < options.maxSamples && (n === 0 || options.now() < deadline); n++) {
    const hands = sampleHands(view, options.rand, unseen);
    const players = hands.map((h, s) => (s === view.seat ? me : playerOf(h)));
    firsts.forEach((first, i) => {
      const place = finishingPlace(position, players, view.seat, first);
      totals[i] = (totals[i] as number) + (SCORES[place] as number);
    });
  }
  // Ties go to the earliest candidate, so to medium's choice.
  return moves[totals.indexOf(Math.max(...totals))] as BotMove;
}
