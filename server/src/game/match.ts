/** Points that end a match: a room can play to 10, or without a limit. */
export type MatchTarget = 10;

export interface Match {
  readonly target: MatchTarget;
  /** By seat; null until the first game of the match starts. */
  readonly points: readonly number[] | null;
  /** By seat, what the game that just finished gave; null while a game is running. */
  readonly lastGame: readonly number[] | null;
  /**
   * Set when a game ends the match. Kept instead of worked out again from the points, because
   * the points of a seat go back to 0 when its player leaves.
   */
  readonly winner: number | null;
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
export function matchWinner(points: readonly number[], target: number): number | null {
  const top = Math.max(...points);
  const seat = points.indexOf(top);
  return top >= target && points.lastIndexOf(top) === seat ? seat : null;
}

export const newMatch = (target: MatchTarget): Match => ({
  target,
  points: null,
  lastGame: null,
  winner: null,
});

/** A new game: the first one of a match, or the one after a match that was won, starts from 0. */
export function startMatchGame(match: Match, seats: number): Match {
  const points =
    match.points && match.winner === null ? match.points : Array<number>(seats).fill(0);
  return { ...match, points, lastGame: null, winner: null };
}

export function finishMatchGame(match: Match, finishOrder: readonly number[]): Match {
  const lastGame = gamePoints(finishOrder);
  const points = lastGame.map((won, seat) => (match.points?.[seat] ?? 0) + won);
  return { ...match, points, lastGame, winner: matchWinner(points, match.target) };
}

/** Someone new takes a seat between two games. */
export const resetSeat = (match: Match, seat: number): Match => ({
  ...match,
  points: match.points?.map((p, i) => (i === seat ? 0 : p)) ?? null,
});
