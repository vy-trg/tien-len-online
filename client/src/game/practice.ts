import {
  chooseEasyMove,
  fullDeck,
  legalPlays,
  nobodyHasPlayed,
  shuffle,
  startFirstGame,
  startLaterGame,
  type Card,
  type RandomInt,
} from "@tien-len/rules";
import { advanceLocal, type LocalGame } from "./localView";

export type Practice = LocalGame;
export { advanceLocal as act };

const SEATS = 4;
const HAND_SIZE = 13;
const UINT32 = 2 ** 32;

/** Uniform: draws that would favour the low numbers are thrown away. */
export const browserRandomInt: RandomInt = (maxExclusive) => {
  const limit = UINT32 - (UINT32 % maxExclusive);
  const draw = new Uint32Array(1);
  do crypto.getRandomValues(draw);
  while ((draw[0] as number) >= limit);
  return (draw[0] as number) % maxExclusive;
};

/**
 * Random, not counted: a count would start over after a reload and meet an id this tab remembers.
 * crypto.randomUUID is missing on plain http, such as on a phone in the same Wi-Fi.
 */
const newGameId = (): string => `local:${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;

/** The same pace as bots at a real table, which also wait for the deal before the first move. */
export const botWaitMs = ({ game }: Practice): number =>
  600 + browserRandomInt(301) + (nobodyHasPlayed(game) ? 1400 : 0);

/** `previousFinishOrder` is given for "Play again": last game's winner leads. */
export function startPractice(
  rand: RandomInt = browserRandomInt,
  previousFinishOrder?: readonly number[],
): Practice {
  const deck = shuffle(fullDeck(), rand);
  const hands = Array.from({ length: SEATS }, (_, seat) =>
    deck.slice(seat * HAND_SIZE, (seat + 1) * HAND_SIZE),
  );
  const game = previousFinishOrder
    ? startLaterGame(hands, previousFinishOrder)
    : startFirstGame(hands);
  return { id: newGameId(), game, tableIsChop: false, round: [] };
}

/** The move of the bot whose turn it is. */
export function botAct(practice: Practice): Practice {
  const { hands, whoseTurn, table, requiredCard } = practice.game;
  const move = chooseEasyMove({ hand: hands[whoseTurn] ?? [], table, requiredCard });
  const after = advanceLocal(practice, move);
  if (!after) throw new Error(`Illegal bot move: ${JSON.stringify(move)}`);
  return after;
}

/** The smallest legal play of whoever's turn it is; null when only passing is left. */
export function suggest({ game }: Practice): Card[] | null {
  const hand = game.hands[game.whoseTurn] ?? [];
  return legalPlays(hand, game.table?.combo ?? null, game.requiredCard)[0] ?? null;
}
