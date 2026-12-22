import type { Card } from "./cards";
import { classify, type ValidCombo } from "./combos";
import { legalPlays } from "./legal";

export type BotMove = { type: "play"; cards: Card[] } | { type: "pass" };

/** All the easy bot looks at. */
export interface EasyBotView {
  readonly hand: readonly Card[];
  readonly table: { readonly combo: ValidCombo } | null;
  readonly requiredCard: Card | null;
}

/**
 * Easy bot: leads with its smallest legal single (which is the required card on the very first
 * play), otherwise answers with its smallest play of the same type and length as the table.
 * It never chops, and passes when it has no such play. Call it only on the seat's own turn.
 */
export function chooseEasyMove(view: EasyBotView): BotMove {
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
