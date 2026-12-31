import { describe, expect, it } from "vitest";
import { beats, card, cardValue, classify, type Card } from "@tien-len/rules";
import type { PlayerView, StateView } from "../protocol";
import { translate, type MessageKey, type Params } from "../i18n";
import {
  cardFile,
  cardWidths,
  tableCardWidths,
  isLegalSelection,
  opponentsLeftToRight,
  placeCards,
  playableValues,
  reconcileSelection,
  selectionHint,
  sortHand,
} from "./hand";

const cards = (...texts: string[]): Card[] => texts.map(card);

const player = (seat: number, over: Partial<PlayerView> = {}): PlayerView => ({
  seat,
  name: `P${seat}`,
  cardCount: 13,
  bot: false,
  difficulty: null,
  left: false,
  score: 0,
  ...over,
});

function view(over: Partial<StateView> = {}): StateView {
  return {
    phase: "playing",
    gameId: "room:1",
    seat: 0,
    host: 0,
    players: [player(0), player(1), player(2)],
    hand: cards("9H", "3S", "KC", "3C"),
    table: null,
    round: [],
    whoseTurn: 0,
    passed: [],
    disconnected: [],
    finishOrder: [],
    requiredCard: null,
    myStats: { roundsWon: 0, chops: 0 },
    turnSeconds: null,
    clock: null,
    pause: null,
    myAuto: null,
    waiting: [],
    match: null,
    turn: null,
    ...over,
  };
}

describe("sortHand", () => {
  it("orders low to high by rank, then suit", () => {
    expect(sortHand(cards("2S", "AH", "3C", "3S", "10D")).map(cardValue)).toEqual(
      cards("3S", "3C", "10D", "AH", "2S").map(cardValue),
    );
  });

  it("does not change the original array", () => {
    const hand = cards("KC", "3S");
    sortHand(hand);
    expect(hand).toEqual(cards("KC", "3S"));
  });
});

describe("cardFile", () => {
  it("names the SVG by rank letter and suit letter", () => {
    expect(cardFile(card("3S"))).toBe("/cards/3S.svg");
    expect(cardFile(card("10H"))).toBe("/cards/10H.svg");
    expect(cardFile(card("JC"))).toBe("/cards/JC.svg");
    expect(cardFile(card("QD"))).toBe("/cards/QD.svg");
    expect(cardFile(card("KS"))).toBe("/cards/KS.svg");
    expect(cardFile(card("AH"))).toBe("/cards/AH.svg");
    expect(cardFile(card("2D"))).toBe("/cards/2D.svg");
  });
});

const FULL = "3S 4S 5S 6S 7S 8S 9S 10S JS QS KS AS 2S".split(" ");

describe("cardWidths", () => {
  // The container is the screen minus the 24px page padding.
  it.each([
    { screen: 320, hand: 56 },
    { screen: 360, hand: 56 },
    { screen: 390, hand: 72 },
    { screen: 430, hand: 72 },
  ])("gives $hand px hand cards on a $screen px phone", ({ screen, hand }) => {
    expect(cardWidths(screen - 24)).toEqual({ hand, table: 84 });
  });

  it("is larger on wide screens, where 13 cards of 13 ranks still fit side by side", () => {
    const { hand } = cardWidths(1320);
    expect(13 * hand + 12 * 8).toBeLessThanOrEqual(1320);
    expect(hand).toBeGreaterThan(90);
  });
});

describe("tableCardWidths", () => {
  it("keeps the hand of a phone and grows with a computer's window", () => {
    expect(tableCardWidths(371, 135).hand).toBeLessThanOrEqual(72);
    const small = tableCardWidths(730, 220).hand;
    const large = tableCardWidths(1500, 340).hand;
    expect(large).toBeGreaterThan(small * 1.8);
  });

  it("fills tall phones with the played cards, but never outgrows the height", () => {
    expect(tableCardWidths(382, 270).played).toBeGreaterThan(140);
    expect(tableCardWidths(382, 90).played).toBe(60);
  });

  it("shows at least half of every card of a full hand on wide screens", () => {
    const { hand } = tableCardWidths(1050, 1000);
    const placed = placeCards(sortHand(cards(...FULL)), 1050, hand);
    for (const { offset } of placed.slice(1)) expect(hand + offset).toBeGreaterThan(hand / 2);
  });
});

describe("placeCards (always one row)", () => {
  const thirteen = sortHand(
    cards("3S", "3C", "4S", "5S", "6S", "7S", "8S", "9S", "10S", "JS", "QS", "KS", "AS"),
  );

  it("fits any number of cards in the width and always shows the printed corner index", () => {
    const hands = [
      thirteen,
      sortHand(cards("3S", "3C", "3D", "3H", "4S", "4C", "4D", "4H", "5S", "5C", "5D", "5H", "6S")),
      sortHand(cards("3S", "3C", "5S", "5C", "7S", "7C", "9S", "9C", "JS", "JC", "KS", "KC", "2H")),
    ];
    for (const hand of hands) {
      for (let count = 1; count <= 13; count++) {
        for (let width = 296; width <= 1400; width += 4) {
          const cardWidth = cardWidths(width).hand;
          const placed = placeCards(hand.slice(0, count), width, cardWidth);
          expect(placed.map((c) => c.card)).toEqual(hand.slice(0, count));
          const steps = placed.slice(1).map((c) => cardWidth + c.offset);
          // The index in the SVGs ends 45/360 from the left edge.
          for (const step of steps) expect(step).toBeGreaterThan(cardWidth * 0.125);
          // Touch targets: 24px from a 390px phone up, never below 18px.
          const target = width >= 390 - 24 ? 24 : 18;
          for (const step of steps) expect(step).toBeGreaterThanOrEqual(target - 0.001);
          expect(cardWidth + steps.reduce((a, s) => a + s, 0)).toBeLessThanOrEqual(width + 0.001);
        }
      }
    }
  });

  it("does not overlap when the cards fit, with a gap between ranks only", () => {
    const placed = placeCards(thirteen, 1320, cardWidths(1320).hand);
    expect(placed[1]?.offset).toBe(0); // 3S 3C
    expect(placed.slice(2).every((c) => c.offset > 0)).toBe(true);
  });

  it("keeps equal ranks closer together than different ranks when cards overlap", () => {
    const offsets = placeCards(thirteen, 366, 72).map((c) => c.offset);
    expect(offsets[1]).toBeLessThan(offsets[2] as number);
  });

  it("handles an empty hand", () => {
    expect(placeCards([], 366, 100)).toEqual([]);
  });
});

describe("playableValues (what gets the playable marker)", () => {
  it("is null when it is not my turn, so nothing is marked", () => {
    expect(playableValues(view({ whoseTurn: 1 }))).toBeNull();
    expect(playableValues(view({ phase: "finished", whoseTurn: null }))).toBeNull();
  });

  it("is null once I passed this round", () => {
    expect(playableValues(view({ passed: [0] }))).toBeNull();
  });

  it("when leading, every card is part of some play", () => {
    expect(playableValues(view())?.size).toBe(4);
  });

  it("on a single, only higher cards count", () => {
    const v = view({
      table: { seat: 1, cards: cards("10D"), chop: false },
      hand: cards("9H", "3S", "KC", "3C", "2S"),
    });
    expect([...(playableValues(v) as Set<number>)].sort()).toEqual(
      [cardValue(card("KC")), cardValue(card("2S"))].sort(),
    );
  });

  it("with a required card, only plays containing it count", () => {
    const v = view({
      hand: cards("3S", "3C", "9H", "KC"),
      requiredCard: card("3S"),
    });
    expect([...(playableValues(v) as Set<number>)].sort()).toEqual(
      [cardValue(card("3S")), cardValue(card("3C"))].sort(),
    );
  });
});

describe("selection", () => {
  it("drops selected cards that left the hand", () => {
    const hand = cards("3S", "4S");
    const selected = new Set([cardValue(card("3S")), cardValue(card("KC"))]);
    expect([...reconcileSelection(selected, hand)]).toEqual([cardValue(card("3S"))]);
  });
});

const tr = (lang: "en" | "vi") => (key: MessageKey, params?: Params) =>
  translate(lang, key, params);
const plain = (text: string) => text.replaceAll("\uFE0E", "");

describe("isLegalSelection", () => {
  const onTable = (hand: Card[], ...table: string[]) =>
    view({ hand, table: { seat: 1, cards: cards(...table), chop: false } });

  it("needs the selection to be exactly one of the legal plays, in any order", () => {
    const v = onTable(cards("9S", "9C", "9D", "KC"), "8S", "8D");
    expect(isLegalSelection(v, cards("9C", "9S"))).toBe(true);
    expect(isLegalSelection(v, cards("9S"))).toBe(false);
    expect(isLegalSelection(v, cards("9S", "9C", "9D"))).toBe(false);
    expect(isLegalSelection(v, [])).toBe(false);
  });

  it("needs the required card", () => {
    const v = view({ hand: cards("3C", "4S"), requiredCard: card("3C") });
    expect(isLegalSelection(v, cards("4S"))).toBe(false);
    expect(isLegalSelection(v, cards("3C"))).toBe(true);
  });

  it("is false when it is not my turn or I passed", () => {
    expect(isLegalSelection(view({ whoseTurn: 1 }), cards("3S"))).toBe(false);
    expect(isLegalSelection(view({ passed: [0] }), cards("3S"))).toBe(false);
  });
});

describe("selectionHint", () => {
  const hint = (lang: "en" | "vi", selected: string[], over: Partial<StateView> = {}) =>
    plain(selectionHint(tr(lang), view({ hand: cards(...selected), ...over }), cards(...selected)));
  const table = (...texts: string[]) => ({ seat: 1, cards: cards(...texts), chop: false });

  it.each([
    [["9H"], "9♥", "9♥"],
    [["9S", "9C"], "Pair of 9s", "Đôi 9"],
    [["JS", "JC", "JD"], "Triple of Js", "Sám J"],
    [["2S", "2C", "2D", "2H"], "Four 2s", "Tứ quý 2"],
    [["3S", "4S", "5S", "6S"], "Straight 3–6", "Sảnh 3–6"],
    [["QS", "KS", "AS"], "Straight Q–A", "Sảnh Q–A"],
    [["3S", "3C", "4S", "4C", "5S", "5C"], "Double straight 3–5", "Đôi thông 3–5"],
  ])("names %s", (selected, en, vi) => {
    expect(hint("en", selected)).toBe(en);
    expect(hint("vi", selected)).toBe(vi);
  });

  it("asks for a selection when nothing is selected; the table names the required card", () => {
    expect(hint("en", [])).toBe("Tap cards to select them");
    expect(hint("en", [], { requiredCard: card("3C") })).toBe("Tap cards to select them");
  });

  it("says when the cards are not a combination", () => {
    expect(hint("en", ["3S", "5C"])).toBe("Not a valid combination");
    expect(hint("vi", ["3S", "5C"])).toBe("Bộ bài không hợp lệ");
  });

  it("says when the required card is missing", () => {
    const over = { requiredCard: card("3C") };
    expect(hint("en", ["4S"], over)).toBe("4♠ · First play must include 3♣");
    expect(hint("vi", ["4S"], over)).toBe("4♠ · Nước đầu tiên phải có 3♣");
  });

  it.each([
    [["9S"], ["10D"], "9♠ · Needs a card higher than 10♦", "9♠ · Cần một lá lớn hơn 10♦"],
    [
      ["9S"],
      ["8S", "8D"],
      "9♠ · Needs a pair higher than the pair of 8s",
      "9♠ · Cần một đôi lớn hơn đôi 8",
    ],
    [
      ["9S", "9C"],
      ["4S", "4C", "4D"],
      "Pair of 9s · Needs a triple higher than the triple of 4s",
      "Đôi 9 · Cần một sám lớn hơn sám 4",
    ],
    [
      ["9S"],
      ["4S", "4C", "4D", "4H"],
      "9♠ · Needs four of a kind higher than the four 4s",
      "9♠ · Cần một tứ quý lớn hơn tứ quý 4",
    ],
    [
      ["9S"],
      ["4S", "5S", "6D"],
      "9♠ · Needs a 3-card straight higher than the straight 4–6",
      "9♠ · Cần một sảnh 3 lá lớn hơn sảnh 4–6",
    ],
    [
      ["9S"],
      ["4S", "4C", "5S", "5C", "6S", "6C"],
      "9♠ · Needs a 3-pair double straight higher than the double straight 4–6",
      "9♠ · Cần một đôi thông 3 đôi lớn hơn đôi thông 4–6",
    ],
  ])("%s on %s says what is needed", (selected, onTable, en, vi) => {
    expect(hint("en", selected, { table: table(...onTable) })).toBe(en);
    expect(hint("vi", selected, { table: table(...onTable) })).toBe(vi);
  });

  it("adds the highest card when only the suit makes the selection lose", () => {
    expect(hint("en", ["8S", "8C"], { table: table("8D", "8H") })).toBe(
      "Pair of 8s · Needs a pair higher than the pair of 8s (8♥ high)",
    );
  });

  const FIVE = "5+ pairs in a row";
  const FOUR = "4+ pairs in a row";
  const THREE = "3+ pairs in a row";
  it.each([
    [
      ["2D"],
      `Needs a higher 2, or chop with four of a kind or ${THREE}`,
      "Cần lá 2 lớn hơn, hoặc chặt bằng tứ quý hay 3 đôi thông trở lên",
    ],
    [
      ["2H"],
      `Needs a chop: four of a kind or ${THREE}`,
      "Phải chặt bằng tứ quý hoặc 3 đôi thông trở lên",
    ],
    [
      ["2S", "2D"],
      `Needs a higher pair of 2s, or chop with ${FOUR}`,
      "Cần đôi 2 lớn hơn, hoặc chặt bằng 4 đôi thông trở lên",
    ],
    [["2S", "2H"], `Needs a chop: ${FOUR}`, "Phải chặt bằng 4 đôi thông trở lên"],
    [["2S", "2C", "2H"], `Needs a chop: ${FIVE}`, "Cần 5 đôi thông trở lên để chặt ba con 2"],
  ])("on %s names the higher 2s and the chops that work", (onTable, en, vi) => {
    expect(hint("en", ["9S"], { table: table(...onTable) })).toBe(`9♠ · ${en}`);
    expect(hint("vi", ["9S"], { table: table(...onTable) })).toBe(`9♠ · ${vi}`);
  });

  it("on every play of one to three 2s, the hint says exactly what the rules allow", () => {
    const twos = cards("2S", "2C", "2D", "2H");
    const pairs = (n: number) =>
      cards(...[3, 4, 5, 6, 7, 8].slice(0, n).flatMap((r) => [`${r}S`, `${r}C`]));
    for (let mask = 1; mask < 15; mask++) {
      const onTable = twos.filter((_, i) => mask & (1 << i));
      const others = twos.filter((_, i) => !(mask & (1 << i)));
      const can = (play: Card[]) => beats(classify(onTable), classify(play));
      // Every same-size group of the 2s that are not on the table.
      const higher = [1, 2, 4, 8, 3, 5, 6, 9, 10, 12]
        .map((m) => others.filter((c) => m & (1 << c.suit)))
        .some((play) => play.length === onTable.length && can(play));
      const fewest = [3, 4, 5, 6].find((n) => can(pairs(n)));

      const v = view({
        hand: cards("9S"),
        table: { seat: 1, cards: onTable, chop: false },
      });
      const text = selectionHint(tr("en"), v, cards("9S"));
      const name = onTable.map((c) => c.suit).join();
      expect(text.includes("higher"), name).toBe(higher);
      expect(text.includes("four of a kind"), name).toBe(can(cards("9S", "9C", "9D", "9H")));
      expect(text.match(/(\d)\+ pairs/)?.[1], name).toBe(String(fewest));
    }
  });

  it("marks a chop, using the same rule as the stats", () => {
    const four = ["9S", "9C", "9D", "9H"];
    expect(hint("en", four, { table: table("2D") })).toBe("Four 9s · Chop");
    expect(hint("vi", four, { table: table("2D") })).toBe("Tứ quý 9 · Chặt");
    const five = ["4S", "4C", "5S", "5C", "6S", "6C", "7S", "7C", "8S", "8C"];
    expect(hint("en", five, { table: table("2S", "2C", "2D") })).toBe("Double straight 4–8 · Chop");
    expect(hint("vi", five, { table: table("2S", "2C", "2D") })).toBe("Đôi thông 4–8 · Chặt");
    const led = table("5S", "5C", "5D", "5H");
    expect(hint("en", four, { table: led })).toBe("Four 9s");
    expect(hint("en", four, { table: { ...led, chop: true } })).toBe("Four 9s · Chop");
  });

  it("gives no reason while it is not my turn, because the table will change", () => {
    expect(hint("en", ["9S"], { whoseTurn: 1, table: table("10D") })).toBe("9♠");
  });
});

describe("opponentsLeftToRight", () => {
  const four = [0, 1, 2, 3].map((s) => player(s));

  it("puts the player who moves right after me on the right (turns run counter-clockwise)", () => {
    // Seat 0 is followed by 3, then 2, then 1.
    expect(opponentsLeftToRight(four, 0).map((p) => p.seat)).toEqual([1, 2, 3]);
    expect(opponentsLeftToRight(four, 2).map((p) => p.seat)).toEqual([3, 0, 1]);
  });

  it("handles two and three players", () => {
    expect(opponentsLeftToRight(four.slice(0, 2), 1).map((p) => p.seat)).toEqual([0]);
    expect(opponentsLeftToRight(four.slice(0, 3), 1).map((p) => p.seat)).toEqual([2, 0]);
  });
});
