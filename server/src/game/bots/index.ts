import type { Difficulty } from "../events";
import { chooseEasyMove, type BotMove } from "./easy";
import { chooseHardMove } from "./hard";
import { chooseMediumMove } from "./medium";
import type { BotView } from "./view";

const BOTS: Record<Difficulty, (view: BotView) => BotMove> = {
  easy: chooseEasyMove,
  medium: chooseMediumMove,
  hard: chooseHardMove,
};

export const chooseBotMove = (difficulty: Difficulty, view: BotView): BotMove =>
  BOTS[difficulty](view);

export type { BotMove };
