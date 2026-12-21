import { beats } from "./beats";
import type { ValidCombo } from "./combos";

const TWO = 15;

/**
 * True if `play` chops the table: it beats a single 2 or a pair of 2s with a different
 * combination, or it beats a play that was itself a chop. The same beat over a play that was
 * merely led (e.g. four of a kind over four of a kind) is an ordinary one.
 */
export function isChop(
  tablePlay: ValidCombo | null,
  tableWasChop: boolean,
  play: ValidCombo,
): boolean {
  if (!tablePlay || !beats(tablePlay, play)) return false;
  if (tableWasChop) return true;
  const onTwos =
    tablePlay.high.rank === TWO && (tablePlay.type === "single" || tablePlay.type === "pair");
  return onTwos && play.type !== tablePlay.type;
}
