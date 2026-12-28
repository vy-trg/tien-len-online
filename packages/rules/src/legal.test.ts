import { describe, expect, test } from "vitest";
import { beats } from "./beats";
import { card, cardValue, fullDeck, type Card } from "./cards";
import { classify, type ValidCombo } from "./combos";
import { legalPlays, playableCards } from "./legal";
import { applyAction, startFirstGame } from "./round";

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(rand: () => number): Card[] {
  const deck = fullDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j] as Card, deck[i] as Card];
  }
  return deck;
}

const hand = (...texts: string[]): Card[] => texts.map(card);
const key = (cards: readonly Card[]) =>
  cards
    .map(cardValue)
    .sort((a, b) => a - b)
    .join(",");
const keys = (plays: readonly (readonly Card[])[]) => plays.map(key).sort();

/** Every subset of the hand that is a valid combination. Slow: reuse it for several tables. */
function validSubsets(h: readonly Card[]) {
  const out: { cards: Card[]; combo: ValidCombo }[] = [];
  for (let mask = 1; mask < 1 << h.length; mask++) {
    const cards = h.filter((_, i) => mask & (1 << i));
    const combo = classify(cards);
    if (combo.type !== "invalid") out.push({ cards, combo });
  }
  return out;
}

/** Reference implementation: try every subset of the hand. */
function bruteForce(
  h: readonly Card[],
  table: ValidCombo | null,
  required: Card | null,
  subsets = validSubsets(h),
) {
  return subsets
    .filter(({ cards }) => !required || cards.some((c) => cardValue(c) === cardValue(required)))
    .filter(({ combo }) => !table || beats(table, combo))
    .map(({ cards }) => cards);
}

const tableOf = (...texts: string[]): ValidCombo => classify(hand(...texts)) as ValidCombo;

describe("legalPlays", () => {
  test("leading: every single, pair, triple, straight is offered", () => {
    const plays = legalPlays(hand("3S", "3C", "4D", "5H"), null, null);
    expect(keys(plays)).toEqual(
      keys([
        hand("3S"),
        hand("3C"),
        hand("4D"),
        hand("5H"),
        hand("3S", "3C"),
        hand("3S", "4D", "5H"),
        hand("3C", "4D", "5H"),
      ]),
    );
  });

  test("on a single, only higher singles and chops are offered", () => {
    const plays = legalPlays(hand("4S", "9H", "2S", "7C", "7D"), tableOf("8S"), null);
    expect(keys(plays)).toEqual(keys([hand("9H"), hand("2S")]));
  });

  test("a four of a kind and a 3-pair double straight chop a single 2", () => {
    const h = hand("5S", "5C", "5D", "5H", "8S", "8C", "9S", "9C", "10S", "10C");
    const plays = legalPlays(h, tableOf("2D"), null);
    expect(keys(plays)).toEqual(
      keys([hand("5S", "5C", "5D", "5H"), hand(...["8S", "8C", "9S", "9C", "10S", "10C"])]),
    );
  });

  test("a triple of 2s can be chopped only by 5 or more pairs in a row", () => {
    const four = ["4S", "4C", "5S", "5C", "6S", "6C", "7S", "7C"];
    const five = [...four, "8S", "8C"];
    const six = [...five, "9S", "9C"];
    const on = tableOf("2S", "2C", "2D");
    expect(legalPlays(hand(...four, "KS", "KC", "KD", "KH"), on, null)).toEqual([]);
    expect(keys(legalPlays(hand(...five), on, null))).toEqual(keys([hand(...five)]));
    expect(keys(legalPlays(hand(...six), on, null))).toEqual(
      keys([hand(...five), hand(...six.slice(2)), hand(...six)]),
    );
  });

  test("the required card must be in every play", () => {
    const h = hand("3S", "3C", "4D", "5H", "9H");
    const plays = legalPlays(h, null, card("3S"));
    expect(plays.length).toBeGreaterThan(0);
    for (const p of plays) expect(p.some((c) => cardValue(c) === cardValue(card("3S")))).toBe(true);
    expect(keys(plays)).toContain(key(hand("3S")));
    expect(keys(plays)).not.toContain(key(hand("9H")));
  });

  test("returns smallest first within the same length", () => {
    const plays = legalPlays(hand("9H", "4S", "6C"), null, null);
    expect(plays.map(key)).toEqual([key(hand("4S")), key(hand("6C")), key(hand("9H"))]);
  });

  test("an empty hand has no plays", () => {
    expect(legalPlays([], null, null)).toEqual([]);
  });

  test("matches brute force on random hands and tables", () => {
    const rand = mulberry32(42);
    for (let i = 0; i < 300; i++) {
      const deck = shuffled(rand);
      const size = 1 + Math.floor(rand() * 13);
      const h = deck.slice(0, size);
      // Table: a random valid play taken from other cards (so it is never in `h`).
      const others = deck.slice(13);
      const tables = bruteForce(others.slice(0, 10), null, null);
      const table =
        rand() < 0.3
          ? null
          : (classify(tables[Math.floor(rand() * tables.length)] as Card[]) as ValidCombo);
      const required = rand() < 0.2 ? (h[Math.floor(rand() * h.length)] as Card) : null;
      expect(keys(legalPlays(h, table, required))).toEqual(keys(bruteForce(h, table, required)));
    }
  });

  test("matches brute force when the table holds a 2 or a chop target", () => {
    const rand = mulberry32(7);
    const tables = [
      tableOf("2H"),
      tableOf("2S", "2C"),
      tableOf("2S", "2C", "2D"),
      tableOf("6S", "6C", "6D", "6H"),
      tableOf("3S", "3C", "4S", "4C", "5S", "5C"),
    ];
    for (let i = 0; i < 200; i++) {
      const h = shuffled(rand).slice(0, 13);
      const subsets = validSubsets(h);
      for (const table of tables) {
        expect(keys(legalPlays(h, table, null))).toEqual(keys(bruteForce(h, table, null, subsets)));
      }
    }
  });

  test("matches brute force on a triple of 2s for hands full of pairs", () => {
    const rand = mulberry32(11);
    const table = tableOf("2S", "2C", "2D");
    let chops = 0;
    for (let i = 0; i < 100; i++) {
      // 13 of the 28 cards from 3 to 9, so long double straights are common.
      const h = shuffled(rand)
        .filter((c) => c.rank <= 9)
        .slice(0, 13);
      const plays = legalPlays(h, table, null);
      chops += plays.length;
      expect(keys(plays)).toEqual(keys(bruteForce(h, table, null)));
    }
    expect(chops).toBeGreaterThan(0);
  });

  test("every offered play is accepted by applyAction", () => {
    const rand = mulberry32(99);
    for (let i = 0; i < 100; i++) {
      const deck = shuffled(rand);
      const hands = [0, 1, 2, 3].map((p) => deck.slice(p * 13, p * 13 + 13));
      const base = startFirstGame(hands);
      const first = legalPlays(hands[base.whoseTurn] as Card[], null, base.requiredCard);
      expect(first.length).toBeGreaterThan(0);
      for (const play of first) {
        expect(applyAction(base, { type: "play", seat: base.whoseTurn, cards: play }).ok).toBe(
          true,
        );
      }
    }
  });
});

describe("playableCards", () => {
  test("is the union of cards in all legal plays", () => {
    const h = hand("3S", "3C", "7D", "9H");
    const set = playableCards(h, tableOf("8S"), null);
    expect([...set].sort()).toEqual([cardValue(card("9H"))]);
  });

  test("everything is playable when leading with no requirement", () => {
    const h = hand("3S", "7D", "9H");
    expect(playableCards(h, null, null).size).toBe(3);
  });
});
