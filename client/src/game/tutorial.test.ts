import { applyAction, card, cardValue, type Card } from "@tien-len/rules";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate, type MessageKey, type Params } from "../i18n";
import {
  readProgress,
  saveProgress,
  LESSONS,
  startLesson,
  tryAction,
  continueLesson,
} from "./tutorial";
import type { LessonRun, LessonAction } from "./tutorial";

const cards = (...texts: string[]): Card[] => texts.map(card);
const play = (...texts: string[]): LessonAction => ({ type: "play", cards: cards(...texts) });
const pass: LessonAction = { type: "pass" };
const t = (key: MessageKey, params?: Params) => translate("en", key, params);

function right(run: LessonRun, action: LessonAction): LessonRun {
  const result = tryAction(t, run, action);
  if (!result.ok) throw new Error(result.why);
  return result.run;
}
function wrong(run: LessonRun, action: LessonAction): string {
  const result = tryAction(t, run, action);
  if (result.ok) throw new Error("accepted");
  return result.why;
}
const next = (run: LessonRun) => continueLesson(run) as LessonRun;

describe("lessons", () => {
  it("there are four, and no lesson deals a card twice", () => {
    expect(LESSONS).toHaveLength(4);
    LESSONS.forEach((_, i) => {
      const { game } = startLesson(i);
      const all = [...game.hands.flat(), ...(game.table?.cards ?? [])].map(cardValue);
      expect(new Set(all).size).toBe(all.length);
      expect(game.whoseTurn).toBe(0);
    });
  });

  it("1: lead the 3♠, then beat a single", () => {
    const run = startLesson(0);
    expect(wrong(run, play("6D"))).toBe(t("error.MUST_INCLUDE_REQUIRED_CARD"));
    expect(wrong(run, play("3S", "6D"))).toBe(t("error.INVALID_COMBO"));
    expect(wrong(run, play())).toBe(t("tutorial.wrong.empty"));
    expect(wrong(run, pass)).toBe("You lead this round, so you can't pass.");
    const second = next(right(run, play("3S")));
    expect(second.game.table?.cards).toEqual(cards("8D"));
    expect(wrong(second, play("6D"))).toBe(t("error.DOES_NOT_BEAT"));
    expect(wrong(second, pass)).toBe(t("tutorial.wrong.pass"));
    for (const c of ["9C", "JH", "KS"]) expect(continueLesson(right(second, play(c)))).toBeNull();
  });

  it("2: lead a pair, then a straight of three or more", () => {
    const run = startLesson(1);
    expect(wrong(run, play("4C"))).toBe(t("tutorial.wrong.pair"));
    expect(wrong(run, play("8S", "9D", "10C"))).toBe(t("tutorial.wrong.pair"));
    expect(wrong(run, play("4C", "8S"))).toBe(t("error.INVALID_COMBO"));
    const second = next(right(run, play("4C", "4H")));
    expect(second.game.table).toBeNull();
    expect(wrong(second, play("KS"))).toBe(t("tutorial.wrong.straight"));
    expect(wrong(second, play("8S", "9D"))).toBe(t("error.INVALID_COMBO"));
    expect(continueLesson(right(second, play("8S", "9D", "10C")))).toBeNull();
    expect(continueLesson(right(second, play("8S", "9D", "10C", "JH")))).toBeNull();
  });

  it("3: pass, beat the winner's low lead, lead the new round", () => {
    const run = startLesson(2);
    expect(wrong(run, play("QS"))).toBe(t("error.DOES_NOT_BEAT"));
    const second = next(right(run, pass));
    expect(second.game.table).toMatchObject({ seat: 1, cards: cards("5C") });
    expect(second.game.passed).toEqual([]);
    expect(wrong(second, pass)).toBe(t("tutorial.wrong.pass"));
    expect(wrong(second, play("4D"))).toBe(t("error.DOES_NOT_BEAT"));
    const third = next(right(second, play("9C")));
    expect(third.game).toMatchObject({ table: null, whoseTurn: 0 });
    expect(wrong(third, pass)).toBe("You lead this round, so you can't pass.");
    expect(wrong(third, play("4D", "QS"))).toBe(t("error.INVALID_COMBO"));
    expect(continueLesson(right(third, play("6S", "6H")))).toBeNull();
  });

  it("4: chop a 2 with a 3-pair double straight", () => {
    const run = startLesson(3);
    expect(wrong(run, play("KH"))).toBe(t("error.DOES_NOT_BEAT"));
    expect(wrong(run, play("6S", "6D", "7C", "7H"))).toBe(t("error.INVALID_COMBO"));
    expect(wrong(run, pass)).toBe(t("tutorial.wrong.pass"));
    const done = right(run, play("6S", "6D", "7C", "7H", "8S", "8D"));
    expect(done.tableIsChop).toBe(true);
    expect(continueLesson(done)).toBeNull();
  });

  it("agrees with the rules: every accepted action is one applyAction accepts", () => {
    LESSONS.forEach((_, i) => {
      const { game } = startLesson(i);
      for (const c of game.hands[0] ?? []) {
        const accepted = tryAction(t, startLesson(i), { type: "play", cards: [c] }).ok;
        if (accepted)
          expect(applyAction(game, { type: "play", seat: 0, cards: [c] }).ok).toBe(true);
      }
    });
  });
});

describe("progress", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is saved and restored, including 'all done'", () => {
    expect(readProgress()).toBe(0);
    saveProgress(2);
    expect(readProgress()).toBe(2);
    saveProgress(4);
    expect(readProgress()).toBe(4);
  });

  it("ignores garbage", () => {
    for (const bad of ["", "x", "-1", "5", "1.5", "null"]) {
      localStorage.setItem("tienlen.tutorial", bad);
      expect(readProgress(), bad).toBe(0);
    }
  });

  it("starts at lesson 1 when localStorage throws", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked, clear: () => {} });
    expect(() => saveProgress(3)).not.toThrow();
    expect(readProgress()).toBe(0);
  });
});
