/** Points that end a match: a room can play to 10, or without a limit. */
export type MatchTarget = 10;

export interface Match {
  readonly target: MatchTarget;
  /** By seat; null until the first game of the match starts. */
  readonly points: readonly number[] | null;
  /** By seat, what the game that just finished gave; null while a game is running. */
  readonly lastGame: readonly number[] | null;
  /** Set when a game ends the match. Stays when that player leaves afterwards. */
  readonly winner: number | null;
  /**
   * Seats whose players had left when the last game ended: they cannot win the match or keep it
   * tied. Missing when there were none.
   */
  readonly gone?: readonly number[];
}

/** Points by finishing place, for each number of players. */
const PLACE_POINTS: Record<number, readonly number[]> = {
  2: [3, 0],
  3: [3, 2, 0],
  4: [3, 2, 1, 0],
};

/** The points one game of a match gives to each seat. The only place that decides them. */
export function gamePoints(finishOrder: readonly number[]): number[] {
  const byPlace = PLACE_POINTS[finishOrder.length] ?? [];
  return finishOrder.map((_, seat) => byPlace[finishOrder.indexOf(seat)] ?? 0);
}

/** The seat that has the most points, if that is enough and nobody else has as many. */
export function matchWinner(
  points: readonly number[],
  target: number,
  gone: readonly number[] = [],
): number | null {
  const here = points.map((p, seat) => (gone.includes(seat) ? -Infinity : p));
  const top = Math.max(...here);
  const seat = here.indexOf(top);
  return top >= target && here.lastIndexOf(top) === seat ? seat : null;
}

export const newMatch = (target: MatchTarget): Match => ({
  target,
  points: null,
  lastGame: null,
  winner: null,
});

/**
 * A new game: the first one of a match, or the one after a match that was won, starts from 0.
 * `seats` has the seat each player had before, by new seat; a new bot has no points yet.
 */
export function startMatchGame({ target, points, winner }: Match, seats: readonly number[]): Match {
  const goesOn = winner === null;
  return {
    target,
    points: seats.map((old) => (goesOn && points?.[old]) || 0),
    lastGame: null,
    winner: null,
  };
}

export function finishMatchGame(
  match: Match,
  finishOrder: readonly number[],
  gone: readonly number[],
): Match {
  const lastGame = gamePoints(finishOrder);
  const points = lastGame.map((won, seat) => (match.points?.[seat] ?? 0) + won);
  const winner = matchWinner(points, match.target, gone);
  return { ...match, points, lastGame, winner, ...(gone.length > 0 && { gone }) };
}

/** Older logs only: a bot takes the seat of a player who left. */
export const resetSeat = (match: Match, seat: number): Match => ({
  ...match,
  points: match.points?.map((p, i) => (i === seat ? 0 : p)) ?? null,
});
