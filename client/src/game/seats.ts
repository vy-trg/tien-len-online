import { nextSeat } from "@tien-len/rules";

export type Position = "me" | "left" | "top" | "right";

/** By number of players, in turn order after me: the next player sits on my right. */
const AROUND: Record<number, readonly Position[]> = {
  2: ["top"],
  3: ["right", "left"],
  4: ["right", "top", "left"],
};

export function positionOf(seat: number, me: number, players: number): Position {
  let turns = 0;
  for (let next = me; next !== seat; next = nextSeat(next, players)) turns++;
  return turns === 0 ? "me" : (AROUND[players]?.[turns - 1] ?? "top");
}

/** Sizes of the small cards of the earlier plays. The CSS of .earlier uses the same numbers. */
const LARGE = 30;
const SMALLEST = 16;
const CARD_RATIO = 1.4;
const PLAY_GAP = 0.3;
const ROW_GAP = 4;

function fits(plays: readonly number[], cardWidth: number, width: number, height: number) {
  const gap = cardWidth * PLAY_GAP;
  const perRow = Math.max(1, Math.floor(width / cardWidth));
  let rows = 1;
  let used = 0;
  for (const cards of plays) {
    const wide = Math.min(cards, perRow) * cardWidth;
    if (used > 0 && used + gap + wide > width) {
      rows++;
      used = 0;
    }
    used += (used > 0 ? gap : 0) + wide;
    rows += Math.ceil(cards / perRow) - 1;
  }
  return rows * cardWidth * CARD_RATIO + (rows - 1) * ROW_GAP <= height;
}

/**
 * The largest cards with which all earlier plays of a round fit in the box. `plays` holds the
 * number of cards of each, oldest first. `skip` is how many of the oldest have to go.
 */
export function fitRound(plays: readonly number[], width: number, height: number) {
  // Larger where the table is.
  const largest = Math.max(LARGE, Math.floor(Math.min(width / 4.5, height * 0.3)));
  for (let cardWidth = largest; cardWidth >= SMALLEST; cardWidth--) {
    if (fits(plays, cardWidth, width, height)) return { cardWidth, skip: 0 };
  }
  let skip = 0;
  while (skip < plays.length && !fits(plays.slice(skip), SMALLEST, width, height)) skip++;
  return { cardWidth: SMALLEST, skip };
}
