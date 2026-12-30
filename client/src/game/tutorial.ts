import {
  applyAction,
  card,
  cardValue,
  classify,
  fullDeck,
  startFirstGame,
  startLaterGame,
  type Card,
  type ComboType,
  type GameState,
} from "@tien-len/rules";
import type { MessageKey } from "../i18n";
import { readStorage, writeStorage } from "../storage";
import { type Translate } from "./hand";
import { advanceLocal, MY_SEAT, type LocalAction, type LocalGame } from "./localView";

export type LessonAction = LocalAction;

interface Step {
  /** The task, and what to say once it is done. */
  task: MessageKey;
  praise: MessageKey;
  /** A combination type, any legal play, or passing. */
  goal: ComboType | "any" | "pass";
  /** What the other seats do before the next step, in turn order (0 → 3 → 2 → 1). */
  then?: readonly (readonly string[] | "pass")[];
}

interface Lesson {
  title: MessageKey;
  hand: readonly string[];
  /** Cards the script needs in the other hands, by seat; the rest of each hand is filler. */
  others?: Readonly<Record<number, readonly string[]>>;
  /** Already on the table when the lesson starts. */
  table?: { seat: number; cards: readonly string[] };
  firstGame?: boolean;
  steps: readonly Step[];
}

export const LESSONS: readonly Lesson[] = [
  {
    title: "tutorial.1.title",
    hand: ["3S", "6D", "9C", "JH", "KS"],
    others: { 3: ["4C"], 2: ["5H"], 1: ["8D"] },
    firstGame: true,
    steps: [
      {
        task: "tutorial.1.lead.task",
        praise: "tutorial.1.lead.praise",
        goal: "single",
        then: [["4C"], ["5H"], ["8D"]],
      },
      { task: "tutorial.1.beat.task", praise: "tutorial.1.beat.praise", goal: "single" },
    ],
  },
  {
    title: "tutorial.2.title",
    hand: ["4C", "4H", "8S", "9D", "10C", "JH", "KS"],
    steps: [
      {
        task: "tutorial.2.pair.task",
        praise: "tutorial.2.pair.praise",
        goal: "pair",
        then: ["pass", "pass", "pass"],
      },
      { task: "tutorial.2.straight.task", praise: "tutorial.2.straight.praise", goal: "straight" },
    ],
  },
  {
    title: "tutorial.3.title",
    hand: ["4D", "6S", "6H", "9C", "JD", "QS"],
    others: { 1: ["5C"] },
    table: { seat: 1, cards: ["AH"] },
    steps: [
      {
        task: "tutorial.3.pass.task",
        praise: "tutorial.3.pass.praise",
        goal: "pass",
        then: ["pass", "pass", ["5C"]],
      },
      {
        task: "tutorial.3.beat.task",
        praise: "tutorial.3.beat.praise",
        goal: "single",
        then: ["pass", "pass", "pass"],
      },
      { task: "tutorial.3.lead.task", praise: "tutorial.3.lead.praise", goal: "any" },
    ],
  },
  {
    title: "tutorial.4.title",
    hand: ["6S", "6D", "7C", "7H", "8S", "8D", "JC", "KH"],
    table: { seat: 1, cards: ["2H"] },
    steps: [
      { task: "tutorial.4.chop.task", praise: "tutorial.4.chop.praise", goal: "doubleStraight" },
    ],
  },
];

const SEATS = [0, 1, 2, 3];

export interface LessonRun extends LocalGame {
  readonly lesson: number;
  readonly step: number;
}

export const lessonAt = (index: number): Lesson => LESSONS[index] as Lesson;
export const stepOf = (run: LessonRun): Step => lessonAt(run.lesson).steps[run.step] as Step;

/** The other seats hold their scripted cards plus unused ones, as many as the learner has. */
function dealLesson({ hand, others = {}, table }: Lesson): Card[][] {
  const scripted = SEATS.map((seat) => (seat === MY_SEAT ? hand : (others[seat] ?? [])).map(card));
  const used = new Set([...scripted.flat(), ...(table?.cards ?? []).map(card)].map(cardValue));
  const unused = fullDeck().filter((c) => !used.has(cardValue(c)));
  return scripted.map((cards) => [...cards, ...unused.splice(0, hand.length - cards.length)]);
}

export function startLesson(index: number): LessonRun {
  const lesson = lessonAt(index);
  const hands = dealLesson(lesson);
  let game: GameState = lesson.firstGame ? startFirstGame(hands) : startLaterGame(hands, [MY_SEAT]);
  if (lesson.table) {
    const cards = lesson.table.cards.map(card);
    const combo = classify(cards);
    if (combo.type === "invalid") throw new Error(`Lesson ${index}: bad table`);
    game = { ...game, table: { seat: lesson.table.seat, cards, combo } };
  }
  return { lesson: index, step: 0, game, tableIsChop: false, round: [] };
}

/** Checks the learner's action against the rules first, then against what the step asks for. */
export function tryAction(
  t: Translate,
  run: LessonRun,
  action: LessonAction,
): { ok: true; run: LessonRun } | { ok: false; why: string } {
  const { goal } = stepOf(run);
  const no = (key: MessageKey) => ({ ok: false, why: t(key) }) as const;
  if (action.type === "play" && action.cards.length === 0) return no("tutorial.wrong.empty");

  const checked = applyAction(run.game, { ...action, seat: MY_SEAT });
  if (!checked.ok) return no(`error.${checked.reason}`);
  if (action.type === "pass" && goal !== "pass") return no("tutorial.wrong.pass");
  if (action.type === "play" && goal !== "any" && classify(action.cards).type !== goal) {
    return no(`tutorial.wrong.${goal}` as MessageKey);
  }
  return { ok: true, run: { ...run, ...advanceLocal(run, action) } };
}

/** After a right action: the others move and the next step starts. Null when the lesson is over. */
export function continueLesson(run: LessonRun): LessonRun | null {
  if (run.step + 1 >= lessonAt(run.lesson).steps.length) return null;
  let local: LocalGame = run;
  for (const move of stepOf(run).then ?? []) {
    const action: LocalAction =
      move === "pass" ? { type: "pass" } : { type: "play", cards: move.map(card) };
    const after = advanceLocal(local, action);
    if (!after) throw new Error(`Lesson ${run.lesson}: scripted move rejected`);
    local = after;
  }
  return { ...run, ...local, step: run.step + 1 };
}

const PROGRESS_KEY = "tienlen.tutorial";

/** The lesson to open, 0-based; LESSONS.length once all are done. */
export function readProgress(): number {
  const saved = Number(readStorage(PROGRESS_KEY) || 0);
  return Number.isInteger(saved) && saved >= 0 && saved <= LESSONS.length ? saved : 0;
}

export const saveProgress = (lesson: number): void => writeStorage(PROGRESS_KEY, String(lesson));
