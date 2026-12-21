import { describe, expect, it } from "vitest";
import { card, cardValue, classify, type Card, type ValidCombo } from "@tien-len/rules";
import type { PlayerView, StateView } from "../protocol";
import { translate, type MessageKey, type Params } from "../i18n";
import {
  cardFile,
  comboLabel,
  describeSelection,
  opponentsLeftToRight,
  playableValues,
  reconcileSelection,
  sortHand,
  splitRows,
  twoRowsNeeded,
} from "./hand";

const cards = (...texts: string[]): Card[] => texts.map(card);

const player = (seat: number, over: Partial<PlayerView> = {}): PlayerView => ({
  seat,
  name: `P${seat}`,
  cardCount: 13,
  bot: false,
  left: false,
  ...over,
});

function view(over: Partial<StateView> = {}): StateView {
  return {
    phase: "playing",
    seat: 0,
    host: 0,
    players: [player(0), player(1), player(2)],
    hand: cards("9H", "3S", "KC", "3C"),
    table: null,
    whoseTurn: 0,
    passed: [],
    disconnected: [],
    finishOrder: [],
    requiredCard: null,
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

describe("rows", () => {
  const thirteen = sortHand(
    cards("3S", "3C", "4S", "5S", "6S", "7S", "8S", "9S", "10S", "JS", "QS", "KS", "AS"),
  );

  it("uses two rows only for 8+ cards on a narrow screen", () => {
    expect(twoRowsNeeded(13, true)).toBe(true);
    expect(twoRowsNeeded(8, true)).toBe(true);
    expect(twoRowsNeeded(7, true)).toBe(false);
    expect(twoRowsNeeded(13, false)).toBe(false);
  });

  it("splits into a lower and a higher row, the first one taking the extra card", () => {
    const rows = splitRows(thirteen, true);
    expect(rows.map((r) => r.length)).toEqual([7, 6]);
    expect(rows.flat()).toEqual(thirteen);
  });

  it("keeps one row otherwise", () => {
    expect(splitRows(thirteen, false)).toEqual([thirteen]);
    expect(splitRows([], true)).toEqual([[]]);
  });
});

describe("playableValues (what is dimmed)", () => {
  it("is null when it is not my turn, so nothing is dimmed", () => {
    expect(playableValues(view({ whoseTurn: 1 }))).toBeNull();
    expect(playableValues(view({ phase: "finished", whoseTurn: null }))).toBeNull();
  });

  it("is null once I passed this round", () => {
    expect(playableValues(view({ passed: [0] }))).toBeNull();
  });

  it("when leading, every card is part of some play", () => {
    expect(playableValues(view())?.size).toBe(4);
  });

  it("on a single, only higher cards stay normal", () => {
    const v = view({
      table: { seat: 1, cards: cards("10D") },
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
  const table = (...texts: string[]) => classify(cards(...texts)) as ValidCombo;

  it("describes nothing, an invalid set, a valid combo and a chop", () => {
    expect(describeSelection([], null)).toEqual({ kind: "none" });
    expect(describeSelection(cards("3S", "5C"), null)).toEqual({ kind: "invalid" });

    const pair = describeSelection(cards("5S", "5C"), null);
    expect(pair).toMatchObject({ kind: "valid", chop: false, combo: { type: "pair" } });

    const four = describeSelection(cards("5S", "5C", "5D", "5H"), table("2D"));
    expect(four).toMatchObject({ kind: "valid", chop: true, combo: { type: "four" } });

    const sameType = describeSelection(cards("KS"), table("9D"));
    expect(sameType).toMatchObject({ kind: "valid", chop: false });
  });

  it("is not a chop if it does not beat the table", () => {
    const weak = describeSelection(cards("3S", "3C", "3D", "3H"), table("KD", "KH"));
    expect(weak).toMatchObject({ kind: "valid", chop: false });
  });

  it("drops selected cards that left the hand", () => {
    const hand = cards("3S", "4S");
    const selected = new Set([cardValue(card("3S")), cardValue(card("KC"))]);
    expect([...reconcileSelection(selected, hand)]).toEqual([cardValue(card("3S"))]);
  });
});

describe("comboLabel", () => {
  const t = (lang: "en" | "vi") => (key: MessageKey, params?: Params) =>
    translate(lang, key, params);
  const valid = (texts: string[]) => classify(cards(...texts)) as ValidCombo;

  it("names each combo in both languages and adds the size for runs", () => {
    expect(comboLabel(t("en"), valid(["5S"]), false)).toBe("Single");
    expect(comboLabel(t("vi"), valid(["5S"]), false)).toBe("Rác");
    expect(comboLabel(t("en"), valid(["5S", "5C", "5D"]), false)).toBe("Triple");
    expect(comboLabel(t("en"), valid(["3S", "4S", "5S", "6S"]), false)).toBe("Straight (4 cards)");
    expect(comboLabel(t("vi"), valid(["3S", "4S", "5S"]), false)).toBe("Sảnh (3 lá)");
    expect(comboLabel(t("en"), valid(["3S", "3C", "4S", "4C", "5S", "5C"]), true)).toBe(
      "Double straight (3 pairs) · Chop",
    );
    expect(comboLabel(t("vi"), valid(["6S", "6C", "6D", "6H"]), true)).toBe("Tứ quý · Chặt");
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
