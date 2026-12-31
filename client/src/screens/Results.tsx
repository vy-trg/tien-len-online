import { useState } from "react";
import { AddBot } from "../components/AddBot";
import { Badge, BotBadge, ErrorLine } from "../components/Common";
import { Confetti, prefersReducedMotion } from "../components/Confetti";
import { leaveCase, useLeaveDialog } from "../components/Leave";
import { MatchTable, MatchWinner } from "../components/MatchResult";
import { MatchSetting } from "../components/MatchSetting";
import { QuickRules } from "../components/QuickRules";
import { signed } from "../components/signed";
import { Notices, useStage } from "../components/Stage";
import { TimerSetting } from "../components/TimerSetting";
import { TopBar } from "../components/TopBar";
import { useI18n } from "../i18nContext";
import { useFocusOnce } from "../game/useGameFlow";
import type { MessageKey } from "../i18n";
import type { Difficulty, MatchTarget, StateView, TurnSeconds } from "../protocol";

const MAX_PLAYERS = 4;

interface Props {
  view: StateView;
  error: string | null;
  again(): void;
  leave(): void;
  addBot(difficulty: Difficulty): void;
  setTimer(seconds: TurnSeconds | null): void;
  setMatch(target: MatchTarget | null): void;
  onFullRules?(): void;
  /** Whether the results take the focus from the table that was here. */
  takeFocus?(): boolean;
}

export function Results({
  view,
  error,
  again,
  leave,
  addBot,
  setTimer,
  setMatch,
  onFullRules,
  takeFocus,
}: Props) {
  const { t } = useI18n();
  const { layout } = useStage();
  const body = useFocusOnce(takeFocus);
  const [rulesOpener, setRulesOpener] = useState<HTMLElement | null>(null);
  const isHost = view.host === view.seat;
  const leaving = useLeaveDialog(leaveCase(view), leave);
  const place = view.finishOrder.indexOf(view.seat) + 1;
  const inMatch = Boolean(view.match?.lastGame);
  const matchWinner = view.match?.winner ?? null;
  const matchOver = matchWinner !== null;
  /** In a match, only winning the whole match is celebrated. */
  const celebrate = inMatch ? matchWinner === view.seat : place === 1;
  const message =
    place === view.finishOrder.length ? "last" : place === 1 && inMatch ? "game" : place;
  const next = view.players.filter((p) => !p.left);
  /** Someone left, or a bot was added. */
  const othersNext = next.length !== view.finishOrder.length || next.length < view.players.length;
  const ranking = [...view.players].sort((a, b) => b.score - a.score);
  const nextGame = othersNext && (
    <p className="hint">{t("results.nextGame", { names: next.map((p) => p.name).join(", ") })}</p>
  );
  return (
    <main className="screen results" data-layout={layout}>
      {celebrate && <Confetti gameId={view.gameId} />}
      <TopBar onHome={leaving.open} onRules={(e) => setRulesOpener(e.currentTarget)} />
      {/* Only this part scrolls; focusable, so that the keyboard can too. */}
      <div
        ref={body}
        className="results-body"
        tabIndex={0}
        role="region"
        aria-label={t("results.title")}
        aria-describedby="result-message"
      >
        <header>
          <h1 className="label">{t(matchOver ? "match.over" : "results.title")}</h1>
          {matchOver ? (
            <>
              <MatchWinner view={view} celebrate={celebrate && !prefersReducedMotion()} />
              {place === 1 && !celebrate && <p className="game-won">{t("match.wonLastGame")}</p>}
            </>
          ) : (
            <p
              id="result-message"
              className="result-message"
              data-celebrate={(celebrate && !prefersReducedMotion()) || undefined}
            >
              {t(`results.message.${message}` as MessageKey)}
            </p>
          )}
        </header>

        {matchOver && <MatchTable view={view} />}

        {matchOver && <h2 className="last-game">{t("match.lastGame")}</h2>}
        <ol className="podium">
          {view.finishOrder.map((seat, index) => {
            const player = view.players.find((p) => p.seat === seat);
            if (!player) return null;
            return (
              <li key={seat} className="podium-row" data-me={seat === view.seat || undefined}>
                <span className="place">{t(`results.place.${index + 1}` as MessageKey)}</span>
                <span className="seat-name">{player.name}</span>
                {seat === view.seat && <Badge>{t("badge.you")}</Badge>}
                {player.bot && <BotBadge difficulty={player.difficulty} />}
                {player.left && <Badge tone="warn">{t("badge.left")}</Badge>}
                {!player.left && (
                  <span className="cards-left">
                    {t(player.cardCount === 1 ? "results.cardsLeftOne" : "results.cardsLeftMany", {
                      count: player.cardCount,
                    })}
                  </span>
                )}
              </li>
            );
          })}
        </ol>

        {view.myStats && (
          <dl className="stats">
            <div>
              <dt>{t("results.roundsWon")}</dt>
              <dd>{view.myStats.roundsWon}</dd>
            </div>
            <div>
              <dt>{t("results.chops")}</dt>
              <dd>{view.myStats.chops}</dd>
            </div>
          </dl>
        )}

        {inMatch ? (
          !matchOver && <MatchTable view={view} />
        ) : (
          <section>
            <h2 id="scoreboard">{t("results.scoreboard")}</h2>
            <ul className="scoreboard" aria-labelledby="scoreboard">
              {ranking.map((p) => (
                <li key={p.seat} data-me={p.seat === view.seat || undefined}>
                  <span>{p.name}</span>
                  <span className="score">{signed(p.score)}</span>
                </li>
              ))}
            </ul>
            <p className="hint">{t("results.justForFun")}</p>
          </section>
        )}

        <MatchSetting view={view} setMatch={setMatch} />
        <TimerSetting view={view} setTimer={setTimer} />
      </div>

      <Notices />

      <div className="actions">
        {isHost ? (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={next.length < 2}
              onClick={again}
            >
              {t(matchOver ? "match.new" : "results.playAgain")}
            </button>
            {nextGame}
            {next.length < 2 && <p className="hint">{t("results.needBot")}</p>}
            {next.length < MAX_PLAYERS && <AddBot addBot={addBot} />}
          </>
        ) : (
          <>
            <p className="hint">{t(matchOver ? "match.waitHost" : "results.waitHost")}</p>
            {nextGame}
          </>
        )}
        <button type="button" className="btn btn-quiet" onClick={leaving.open}>
          {t("results.leave")}
        </button>
        <ErrorLine code={error} />
      </div>
      {leaving.dialog}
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
