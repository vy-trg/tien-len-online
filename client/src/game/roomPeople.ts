import type { PlayerView, WaiterView } from "../protocol";

export const MAX_PLAYERS = 4;

interface Room {
  players: readonly (Pick<PlayerView, "bot"> & { left?: boolean })[];
  waiting: readonly WaiterView[];
}

/** Four people are a full room, with those who wait. Bots make room, and who left is gone. */
export const isFull = ({ players, waiting }: Room): boolean =>
  players.filter((p) => !p.bot && !p.left).length + waiting.length >= MAX_PLAYERS;

/** Everyone for the next game, bots included; more than four if bots have to make room. */
export const forNextGame = ({ players, waiting }: Room): number =>
  players.filter((p) => !p.left).length + waiting.length;
