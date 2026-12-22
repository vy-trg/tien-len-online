import { cardValue, compareCards, fullDeck, type Card } from "@tien-len/rules";
import type { RandomInt } from "../shuffle";
import type { BotView } from "./view";

const TWO = 15;
const MAX_TRIES = 30;

/** Cards nobody has seen yet: not in the bot's hand and not played. */
export function unseenCards(view: BotView): Card[] {
  const known = new Set([...view.hand, ...view.played].map(cardValue));
  return fullDeck().filter((c) => !known.has(cardValue(c)));
}

/**
 * One guess at every hand, by seat: the bot's own, and random unseen cards for the others. With
 * 2 or 3 players some unseen cards are left over, as in the real deal.
 *
 * Someone who passed on a single probably holds nothing higher, so guesses where they do are
 * dealt again (a few times at most). 2s do not count: players hold them back on purpose.
 */
export function sampleHands(
  view: BotView,
  rand: RandomInt,
  unseen: readonly Card[] = unseenCards(view),
): Card[][] {
  const { table } = view;
  const passed = table?.combo.type === "single" ? view.passed : [];
  const unlikely = (c: Card) =>
    table !== null && c.rank !== TWO && compareCards(c, table.combo.high) > 0;

  const deck = [...unseen];
  for (let tries = 1; ; tries++) {
    let next = 0;
    const hands = view.cardCounts.map((count, seat) => {
      if (seat === view.seat) return [...view.hand];
      // Fisher-Yates, only as far as cards are needed.
      const end = next + count;
      for (; next < end; next++) {
        const j = next + rand(deck.length - next);
        [deck[next], deck[j]] = [deck[j] as Card, deck[next] as Card];
      }
      return deck.slice(end - count, end);
    });
    if (tries >= MAX_TRIES || !passed.some((s) => hands[s]?.some(unlikely))) return hands;
  }
}
