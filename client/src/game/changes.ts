import { cardValue } from "@tien-len/rules";
import type { StateView } from "../protocol";

/** What happened between two views of a game, for the sounds and the motion. */
export interface Changes {
  /** A new game: the cards are being dealt. */
  deal: boolean;
  /** A play that is not a chop. */
  play: boolean;
  chop: boolean;
  /** The round ended and the table was cleared. */
  clear: boolean;
  /** My turn started. */
  turn: boolean;
  /** The game is over, and I placed first or won the match. */
  win: boolean;
}

export const NO_CHANGES: Changes = {
  deal: false,
  play: false,
  chop: false,
  clear: false,
  turn: false,
  win: false,
};

const HAND_SIZE = 13;

const nobodyHasPlayed = ({ table, round, players }: StateView): boolean =>
  !table && round.length === 0 && players.every((p) => p.left || p.cardCount === HAND_SIZE);

const tableId = ({ table }: StateView): string => table?.cards.map(cardValue).join() ?? "";

const iWon = ({ phase, finishOrder, match, seat }: StateView): boolean =>
  phase === "finished" && (finishOrder[0] === seat || match?.winner === seat);

/**
 * Compares the view on the screen with a newer one. Views in between may be missing: only what is
 * still true in the new view counts. The first view of a game or of a connection has nothing to be
 * compared with, so the caller must not ask.
 */
export function changesBetween(prev: StateView, next: StateView): Changes {
  const sameGame = prev.gameId === next.gameId;
  const running = sameGame && prev.phase === "playing";
  const tableChanged = running && tableId(prev) !== tableId(next);
  const deal = next.phase === "playing" && !running && nobodyHasPlayed(next);
  const played = tableChanged && next.table !== null;
  const mine = next.phase === "playing" && next.whoseTurn === next.seat;
  return {
    deal,
    play: played && !next.table?.chop,
    chop: played && next.table?.chop === true,
    clear: tableChanged && !next.table && next.phase === "playing",
    turn: mine && (deal || tableChanged || (running && prev.whoseTurn !== prev.seat)),
    win: iWon(next) && !(sameGame && iWon(prev)),
  };
}

const TICK_SECONDS = [5, 4, 3, 2, 1];

/** The last seconds of a turn that are still to come, and in how many ms each of them starts. */
export const ticksLeft = (leftMs: number): { second: number; inMs: number }[] =>
  TICK_SECONDS.map((second) => ({ second, inMs: leftMs - second * 1000 })).filter(
    ({ inMs }) => inMs >= 0,
  );
