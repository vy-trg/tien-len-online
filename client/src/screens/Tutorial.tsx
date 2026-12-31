import { cardValue, type Card } from "@tien-len/rules";
import { useState } from "react";
import { Hand } from "../components/Hand";
import { Opponents } from "../components/Seat";
import { TopBar } from "../components/TopBar";
import {
  comboLabel,
  playableValues,
  selectionHint,
  shortCard,
  sortHand,
  tableCombo,
} from "../game/hand";
import { localView } from "../game/localView";
import {
  continueLesson,
  lessonAt,
  LESSONS,
  readProgress,
  saveProgress,
  startLesson,
  stepOf,
  tryAction,
  type LessonAction,
} from "../game/tutorial";
import { useI18n } from "../i18nContext";
import { PlayedCards } from "./Table";

interface Props {
  onHome(): void;
  onPractice(): void;
}

export function Tutorial({ onHome, onPractice }: Props) {
  const { t } = useI18n();
  const [lesson, setLesson] = useState(readProgress);

  function open(index: number) {
    saveProgress(index);
    setLesson(index);
  }

  return (
    <main className="screen table-screen tutorial">
      <TopBar onHome={onHome} />
      {lesson < LESSONS.length ? (
        <>
          <nav className="lesson-nav" aria-label={t("tutorial.title")}>
            <button
              type="button"
              className="btn btn-small"
              disabled={lesson === 0}
              onClick={() => open(lesson - 1)}
            >
              {t("tutorial.back")}
            </button>
            <Dots current={lesson} />
            <button type="button" className="btn btn-small" onClick={() => open(lesson + 1)}>
              {t("tutorial.skip")}
            </button>
          </nav>
          <LessonScreen key={lesson} index={lesson} onDone={() => open(lesson + 1)} />
        </>
      ) : (
        <>
          <h1 className="screen-title">{t("tutorial.done.title")}</h1>
          <p>{t("tutorial.done.text")}</p>
          <button type="button" className="btn btn-primary" onClick={onPractice}>
            {t("practice.start")}
          </button>
          <button type="button" className="btn" onClick={() => open(0)}>
            {t("tutorial.restart")}
          </button>
        </>
      )}
    </main>
  );
}

function Dots({ current }: { current: number }) {
  const { t } = useI18n();
  const label = t("tutorial.progress", { current: current + 1, total: LESSONS.length });
  return (
    <div className="dots" role="img" aria-label={label}>
      {LESSONS.map((lesson, i) => (
        <i key={lesson.title} data-on={i <= current || undefined} />
      ))}
      <span>
        {current + 1}/{LESSONS.length}
      </span>
    </div>
  );
}

function LessonScreen({ index, onDone }: { index: number; onDone(): void }) {
  const { t } = useI18n();
  const [run, setRun] = useState(() => startLesson(index));
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [why, setWhy] = useState("");
  /** The step's action was right; waiting for Next. */
  const [done, setDone] = useState(false);

  const view = localView(run, t("badge.you"));
  const hand = sortHand(view.hand);
  const chosen = hand.filter((c) => selected.has(cardValue(c)));
  const table = tableCombo(view);
  const step = stepOf(run);

  function toggle(card: Card) {
    if (done) return;
    setWhy("");
    setSelected((previous) => {
      const next = new Set(previous);
      if (!next.delete(cardValue(card))) next.add(cardValue(card));
      return next;
    });
  }

  function submit(action: LessonAction) {
    const result = tryAction(t, run, action);
    if (!result.ok) return setWhy(result.why);
    setRun(result.run);
    setSelected(new Set());
    setWhy("");
    setDone(true);
  }

  function next() {
    const following = continueLesson(run);
    if (!following) return onDone();
    setRun(following);
    setDone(false);
  }

  return (
    <>
      <header className="lesson-head">
        <h1>{t(lessonAt(index).title)}</h1>
        <p data-testid="task" role="status" data-praise={done || undefined}>
          {t(done ? step.praise : step.task)}
        </p>
      </header>

      <Opponents view={view} />

      <section className="felt" aria-label={t("app.name")}>
        {view.table && table ? (
          <>
            <PlayedCards cards={view.table.cards} />
            <p className="played-by">
              {t("table.lastPlay", {
                name: view.players[view.table.seat]?.name ?? "",
                combo: comboLabel(t, table, view.table.chop),
              })}
            </p>
          </>
        ) : (
          <p className="played-by">
            {view.requiredCard
              ? t("table.emptyLeadRequired", { card: shortCard(view.requiredCard) })
              : t("table.emptyLead")}
          </p>
        )}
      </section>

      <section className="dock">
        <p className="selection" aria-live="polite" data-testid="live-hint">
          {!done && selectionHint(t, view, chosen)}
        </p>
        <Hand
          hand={hand}
          selected={selected}
          playable={done ? null : playableValues(view)}
          requiredCard={view.requiredCard}
          onToggle={toggle}
        />
        <div className="buttons">
          {done ? (
            <button type="button" className="btn btn-primary big" onClick={next}>
              {t("tutorial.next")}
            </button>
          ) : (
            <>
              <button type="button" className="btn big" onClick={() => submit({ type: "pass" })}>
                {t("action.pass")}
              </button>
              {/* Never disabled, unlike the real table: a wrong play gets an explanation. */}
              <button
                type="button"
                className="btn btn-primary big"
                onClick={() => submit({ type: "play", cards: chosen })}
              >
                {t("action.play")}
              </button>
            </>
          )}
        </div>
        <p className="reason" role="alert" data-empty={why === "" || undefined}>
          {why}
        </p>
      </section>
    </>
  );
}
