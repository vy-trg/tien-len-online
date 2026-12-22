import type { Difficulty } from "../events";
import { chooseEasyMove, type BotMove } from "./easy";
import { chooseHardMove, type ThinkOptions } from "./hard";
import { chooseMediumMove } from "./medium";
import type { BotView } from "./view";

const BOTS: Record<Difficulty, (view: BotView, options?: ThinkOptions) => BotMove> = {
  easy: chooseEasyMove,
  medium: chooseMediumMove,
  hard: chooseHardMove,
};

/** `options` is only for tests and the benchmark; easy and medium ignore it. */
export const chooseBotMove = (
  difficulty: Difficulty,
  view: BotView,
  options?: ThinkOptions,
): BotMove => BOTS[difficulty](view, options);

export type { BotMove };
