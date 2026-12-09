import { describe, expect, it } from "vitest";
import { fullDeck, cardValue } from "@tien-len/rules";
import { deal } from "./deal";

describe("deal", () => {
  it.each([2, 3, 4])("gives %i players 13 cards each and sets the rest aside", (n) => {
    const deck = fullDeck();
    const { hands, rest } = deal(deck, n);
    expect(hands).toHaveLength(n);
    for (const h of hands) expect(h).toHaveLength(13);
    expect(rest).toHaveLength(52 - 13 * n);
    const all = [...hands.flat(), ...rest].map(cardValue).sort((a, b) => a - b);
    expect(all).toEqual(deck.map(cardValue));
  });

  it("deals from the top of the deck in blocks of 13", () => {
    const deck = fullDeck();
    const { hands } = deal(deck, 2);
    expect(hands[0]).toEqual(deck.slice(0, 13));
    expect(hands[1]).toEqual(deck.slice(13, 26));
  });

  it("rejects player counts outside 2..4 and short decks", () => {
    expect(() => deal(fullDeck(), 1)).toThrow();
    expect(() => deal(fullDeck(), 5)).toThrow();
    expect(() => deal(fullDeck().slice(0, 30), 4)).toThrow();
  });
});
