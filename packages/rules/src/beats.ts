import { compareCards } from "./cards";
import type { Combo, ValidCombo } from "./combos";

const TWO = 15;

const isDoubleStraight = (c: ValidCombo, pairs: number) =>
  c.type === "doubleStraight" && c.length === pairs * 2;
const isLongDoubleStraight = (c: ValidCombo) => c.type === "doubleStraight" && c.length >= 8;
const FIVE_PAIRS = 10;

/**
 * Chops, weakest to strongest: 3-pair double straight < four of a kind < 4+-pair double straight.
 * Only a double straight of 5 or more pairs also chops a triple of 2s.
 * They work across lengths, which the normal same-type-same-length rule does not allow.
 */
function chops(current: ValidCombo, candidate: ValidCombo): boolean {
  const onTwo = current.high.rank === TWO;
  if (current.type === "single" && onTwo) {
    return candidate.type === "four" || candidate.type === "doubleStraight";
  }
  if (current.type === "pair" && onTwo) return isLongDoubleStraight(candidate);
  if (current.type === "triple" && onTwo) {
    return candidate.type === "doubleStraight" && candidate.length >= FIVE_PAIRS;
  }
  if (current.type === "four") return isLongDoubleStraight(candidate);
  if (isDoubleStraight(current, 3))
    return candidate.type === "four" || isLongDoubleStraight(candidate);
  if (isLongDoubleStraight(current)) {
    return isLongDoubleStraight(candidate) && candidate.length > current.length;
  }
  return false;
}

/** True if `candidate` may be played on top of `current`. Invalid combos never beat or get beaten. */
export function beats(current: Combo, candidate: Combo): boolean {
  if (current.type === "invalid" || candidate.type === "invalid") return false;
  if (current.type === candidate.type && current.length === candidate.length) {
    return compareCards(candidate.high, current.high) > 0;
  }
  return chops(current, candidate);
}
