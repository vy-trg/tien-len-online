import {
  applyAction,
  classify,
  fullDeck,
  isChop,
  isGameOver,
  startFirstGame,
  type Card,
} from "@tien-len/rules";
import { seededRandomInt } from "../../testing/prng";
import type { Difficulty } from "../events";
import { shuffle } from "../shuffle";
import { chooseBotMove } from "./index";
import { botViewOf } from "./view";

/**
 * Plays one seeded first game between bots (seat i plays levels[i]) and returns the finish order.
 * Throws if a bot makes a move the rules reject. Used by tests and the strength benchmark.
 */
export function playBotGame(levels: readonly Difficulty[], seed: number): number[] {
  const deck = shuffle(fullDeck(), seededRandomInt(seed));
  let state = startFirstGame(levels.map((_, p) => deck.slice(p * 13, p * 13 + 13)));
  const played: Card[] = [];
  let tableIsChop = false;
  for (let steps = 0; !isGameOver(state); steps++) {
    if (steps > 1000) throw new Error(`Game ${seed} did not finish`);
    const seat = state.whoseTurn;
    const move = chooseBotMove(
      levels[seat] as Difficulty,
      botViewOf(state, seat, played, tableIsChop),
    );
    const result = applyAction(state, { ...move, seat });
    if (!result.ok) {
      throw new Error(
        `Game ${seed}, seat ${seat} (${levels[seat]}): ${JSON.stringify(move)} -> ${result.reason}`,
      );
    }
    if (move.type === "play") {
      const combo = classify(move.cards);
      const chop: boolean =
        combo.type !== "invalid" && isChop(state.table?.combo ?? null, tableIsChop, combo);
      played.push(...move.cards);
      tableIsChop = chop;
    }
    state = result.state;
    if (!state.table) tableIsChop = false;
  }
  return [...state.finished];
}
