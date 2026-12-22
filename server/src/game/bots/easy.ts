import { classify, legalPlays, type Card } from "@tien-len/rules";
import type { BotView } from "./view";

export type BotMove = { type: "play"; cards: Card[] } | { type: "pass" };

/**
 * Easy bot: leads with its smallest legal single (which is the required card on the very first
 * play), otherwise answers with its smallest play of the same type and length as the table.
 * It never chops, and passes when it has no such play. Call it only on the seat's own turn.
 */
export function chooseEasyMove(view: BotView): BotMove {
  const table = view.table?.combo ?? null;
  const plays = legalPlays(view.hand, table, view.requiredCard);
  const pick = table
    ? plays.find((cards) => {
        const combo = classify(cards);
        return combo.type === table.type && cards.length === table.length;
      })
    : plays[0];
  return pick ? { type: "play", cards: pick } : { type: "pass" };
}
