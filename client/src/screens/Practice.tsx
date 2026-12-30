import { isGameOver, type RandomInt } from "@tien-len/rules";
import { useEffect, useState } from "react";
import { QuickRules } from "../components/QuickRules";
import { useStage } from "../components/Stage";
import { TopBar } from "../components/TopBar";
import { localView, MY_SEAT, type LocalAction } from "../game/localView";
import { act, botAct, browserRandomInt, startPractice, suggest } from "../game/practice";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";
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
  const { layout } = useStage();
  const [practice, setPractice] = useState(() => startPractice(rand));
  const [rulesOpener, setRulesOpener] = useState<HTMLElement | null>(null);
  const { game } = practice;
  const over = isGameOver(game);

  useEffect(() => {
    if (over || game.whoseTurn === MY_SEAT) return;
    // The same pace as bots at a real table.
    const id = setTimeout(() => setPractice(botAct), 600 + browserRandomInt(301));
    return () => clearTimeout(id);
  }, [game, over]);

  function move(action: LocalAction): boolean {
    if (game.whoseTurn !== MY_SEAT) return false;
    const after = act(practice, action);
    if (after) setPractice(after);
    return after !== null;
  }

  const view = localView(practice, t("badge.you"));
  if (!over) {
    return (
      <Table
        view={view}
        error={null}
        play={async (cards) => move({ type: "play", cards })}
        pass={() => move({ type: "pass" })}
        practice={{ onHome, hint: () => suggest(practice) }}
      />
    );
  }

  const place = game.finished.indexOf(MY_SEAT) + 1;
  return (
    <main className="screen results" data-layout={layout}>
      <TopBar onHome={onHome} onRules={(e) => setRulesOpener(e.currentTarget)} />
      <div className="results-body" tabIndex={0} role="region" aria-label={t("results.title")}>
        <header>
          <h1 className="label">{t("results.title")}</h1>
          <p className="result-message">
            {t(`results.message.${place === game.seats ? "last" : place}` as MessageKey)}
          </p>
        </header>
        <ol className="podium">
          {game.finished.map((seat, i) => (
            <li key={seat} className="podium-row" data-me={seat === MY_SEAT || undefined}>
              <span className="place">{t(`results.place.${i + 1}` as MessageKey)}</span>
              <span className="seat-name">{view.players[seat]?.name}</span>
            </li>
          ))}
        </ol>
        <p className="hint">{t("practice.notScored")}</p>
      </div>
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setPractice(startPractice(rand, game.finished))}
        >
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
