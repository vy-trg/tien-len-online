import { isGameOver, type RandomInt } from "@tien-len/rules";
import { useEffect, useMemo, useState } from "react";
import { QuickRules } from "../components/QuickRules";
import { useStage } from "../components/Stage";
import { TopBar } from "../components/TopBar";
import { localView, MY_SEAT, type LocalAction } from "../game/localView";
import { act, botAct, botWaitMs, browserRandomInt, startPractice, suggest } from "../game/practice";
import { useFocusOnce, useGameFlow } from "../game/useGameFlow";
import { useGameSounds } from "../game/useGameSounds";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";
import type { StateView } from "../protocol";
import { Table } from "./Table";

interface Props {
  onHome(): void;
  onFullRules?(): void;
  /** Only tests pass their own. */
  rand?: RandomInt;
}

/** A game against three easy bots that runs entirely in the browser. */
export function Practice({ onHome, onFullRules, rand = browserRandomInt }: Props) {
  const { t } = useI18n();
  const [practice, setPractice] = useState(() => startPractice(rand));
  const { game } = practice;
  const over = isGameOver(game);

  const myName = t("badge.you");
  const view = useMemo(() => localView(practice, myName), [practice, myName]);
  const { flow, takeFocus } = useGameFlow(view, { startsNow: true });
  useGameSounds(flow);

  useEffect(() => {
    if (over || game.whoseTurn === MY_SEAT) return;
    const id = setTimeout(() => setPractice(botAct), botWaitMs(practice));
    return () => clearTimeout(id);
  }, [practice, game, over]);

  function move(action: LocalAction): boolean {
    if (game.whoseTurn !== MY_SEAT) return false;
    const after = act(practice, action);
    if (after) setPractice(after);
    return after !== null;
  }

  if (!over || flow.held) {
    return (
      <Table
        view={flow.held ?? view}
        flow={flow}
        error={null}
        play={async (cards) => move({ type: "play", cards })}
        pass={() => move({ type: "pass" })}
        practice={{ onHome, hint: () => suggest(practice) }}
      />
    );
  }

  return (
    <PracticeResults
      view={view}
      takeFocus={takeFocus}
      onAgain={() => setPractice(startPractice(rand, game.finished))}
      onHome={onHome}
      onFullRules={onFullRules}
    />
  );
}

interface ResultsProps {
  view: StateView;
  takeFocus(): boolean;
  onAgain(): void;
  onHome(): void;
  onFullRules?(): void;
}

function PracticeResults({ view, takeFocus, onAgain, onHome, onFullRules }: ResultsProps) {
  const { t } = useI18n();
  const { layout } = useStage();
  const [rulesOpener, setRulesOpener] = useState<HTMLElement | null>(null);
  const body = useFocusOnce(takeFocus);
  const { finishOrder } = view;
  const place = finishOrder.indexOf(MY_SEAT) + 1;
  return (
    <main className="screen results" data-layout={layout}>
      <TopBar onHome={onHome} onRules={(e) => setRulesOpener(e.currentTarget)} />
      <div
        ref={body}
        className="results-body"
        tabIndex={0}
        role="region"
        aria-label={t("results.title")}
        aria-describedby="result-message"
      >
        <header>
          <h1 className="label">{t("results.title")}</h1>
          <p id="result-message" className="result-message">
            {t(`results.message.${place === finishOrder.length ? "last" : place}` as MessageKey)}
          </p>
        </header>
        <ol className="podium">
          {finishOrder.map((seat, i) => (
            <li key={seat} className="podium-row" data-me={seat === MY_SEAT || undefined}>
              <span className="place">{t(`results.place.${i + 1}` as MessageKey)}</span>
              <span className="seat-name">{view.players[seat]?.name}</span>
            </li>
          ))}
        </ol>
        <p className="hint">{t("practice.notScored")}</p>
      </div>
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={onAgain}>
          {t("results.playAgain")}
        </button>
        <button type="button" className="btn" onClick={onHome}>
          {t("practice.home")}
        </button>
      </div>
      {rulesOpener && (
        <QuickRules
          returnTo={rulesOpener}
          onClose={() => setRulesOpener(null)}
          onFullRules={onFullRules}
        />
      )}
    </main>
  );
}
