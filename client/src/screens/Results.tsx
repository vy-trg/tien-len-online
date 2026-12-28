import { useState } from "react";
import { Badge, BotBadge, ErrorLine } from "../components/Common";
import { Confetti, prefersReducedMotion } from "../components/Confetti";
import { leaveCase, useLeaveDialog } from "../components/Leave";
import { QuickRules } from "../components/QuickRules";
import { TimerSetting } from "../components/TimerSetting";
import { TopBar } from "../components/TopBar";
import { useI18n } from "../i18nContext";
import type { MessageKey } from "../i18n";
import type { StateView, TurnSeconds } from "../protocol";

interface Props {
  view: StateView;
  error: string | null;
  again(): void;
  leave(): void;
  setTimer(seconds: TurnSeconds | null): void;
  onFullRules?(): void;
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

export function Results({ view, error, again, leave, setTimer, onFullRules }: Props) {
  const { t } = useI18n();
  const [rulesOpener, setRulesOpener] = useState<HTMLElement | null>(null);
  const isHost = view.host === view.seat;
  const leaving = useLeaveDialog(leaveCase(view), leave);
  const place = view.finishOrder.indexOf(view.seat) + 1;
  const message = place === view.finishOrder.length ? "last" : place;
  const ranking = [...view.players].sort((a, b) => b.score - a.score);
  return (
    <main className="screen results">
      {place === 1 && <Confetti gameId={view.gameId} />}
      <TopBar onHome={leaving.open} onRules={(e) => setRulesOpener(e.currentTarget)} />
      <header>
        <h1 className="label">{t("results.title")}</h1>
        <p
          className="result-message"
          data-celebrate={(place === 1 && !prefersReducedMotion()) || undefined}
        >
          {t(`results.message.${message}` as MessageKey)}
        </p>
      </header>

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
              <span className="cards-left">
                {t(player.cardCount === 1 ? "results.cardsLeftOne" : "results.cardsLeftMany", {
                  count: player.cardCount,
                })}
              </span>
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

      <TimerSetting view={view} setTimer={setTimer} />

      <div className="actions">
        {isHost ? (
          <button type="button" className="btn btn-primary" onClick={again}>
            {t("results.playAgain")}
          </button>
        ) : (
          <p className="hint">{t("results.waitHost")}</p>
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
