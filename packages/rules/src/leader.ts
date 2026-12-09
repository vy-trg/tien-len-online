import { type Card, compareCards } from "./cards";

/** The seat holding the lowest dealt card leads and must include that card in its first play. */
export function firstGameLeader(hands: readonly (readonly Card[])[]): {
  seat: number;
  requiredCard: Card;
} {
  let best: { seat: number; requiredCard: Card } | undefined;
  hands.forEach((hand, seat) => {
    for (const c of hand) {
      if (!best || compareCards(c, best.requiredCard) < 0) best = { seat, requiredCard: c };
    }
  });
  if (!best) throw new Error("No cards dealt");
  return best;
}

/** `previousFinishOrder[0]` is the previous game's winner. */
export function laterGameLeader(previousFinishOrder: readonly number[]): number {
  const winner = previousFinishOrder[0];
  if (winner === undefined) throw new Error("Previous finish order is empty");
  return winner;
}
