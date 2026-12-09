import type { Card } from "@tien-len/rules";

export const HAND_SIZE = 13;

export function deal(
  deck: readonly Card[],
  playerCount: number,
): { hands: Card[][]; rest: Card[] } {
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 4) {
    throw new Error(`Cannot deal to ${playerCount} players`);
  }
  const needed = playerCount * HAND_SIZE;
  if (deck.length < needed) throw new Error("Deck too small");
  const hands = Array.from({ length: playerCount }, (_, i) =>
    deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE),
  );
  return { hands, rest: deck.slice(needed) };
}
