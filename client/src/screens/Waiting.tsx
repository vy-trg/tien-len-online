import { useState } from "react";
import { AddBot } from "../components/AddBot";
import { Badge, BotBadge, ErrorLine } from "../components/Common";
import { useLeaveDialog, waiterLeaveCase } from "../components/Leave";
import { MatchSetting } from "../components/MatchSetting";
import { NextPlayers } from "../components/NextPlayers";
import { PointsBadge, usePoints } from "../components/PointsBadge";
import { QuickRules } from "../components/QuickRules";
import { TimerSetting } from "../components/TimerSetting";
import { TopBar } from "../components/TopBar";
import { forNextGame, isFull, MAX_PLAYERS } from "../game/roomPeople";
import { useI18n } from "../i18nContext";
import type { Difficulty, MatchTarget, TurnSeconds, WaitingView } from "../protocol";

interface Props {
  view: WaitingView;
  code: string;
  error: string | null;
  again(): void;
  leave(): void;
  addBot(difficulty: Difficulty): void;
  pickBot(waiting: number, seat: number): void;
  setTimer(seconds: TurnSeconds | null): void;
  setMatch(target: MatchTarget | null): void;
  onFullRules?(): void;
}

/** For someone who joined during or after a game, until the next one starts. */
export function Waiting(props: Props) {
  const { view, code, error, again, leave, addBot, pickBot, setTimer, setMatch } = props;
  const { t } = useI18n();
  const inMatch = view.match !== null;
  const points = usePoints(inMatch);
  const leaving = useLeaveDialog(waiterLeaveCase(view), leave);
  const [rulesOpener, setRulesOpener] = useState<HTMLElement | null>(null);
  const me = view.waiting.find((w) => w.id === view.me);
  const playing = view.phase === "playing";
  /** Everyone with a seat has left. */
  const isHost = me?.host === true;
  const count = forNextGame(view);
  const next = !playing
    ? isHost
      ? "waiting.youStart"
      : "waiting.hostCanStart"
    : isHost
      ? "waiting.youAreHost"
      : me?.back
        ? "waiting.dealtInBack"
        : "waiting.dealtIn";

  return (
    <main className="screen lobby">
      <TopBar onHome={leaving.open} onRules={(e) => setRulesOpener(e.currentTarget)} />
      <h1 className="screen-title">{t("waiting.title", { code })}</h1>

      <div className="felt-note" role="status">
        <strong>{t(playing ? "waiting.playing" : "waiting.over")}</strong>
        <p>{t(next, { points: me ? points(me) : "" })}</p>
      </div>

      {view.players.length > 0 && (
        <section>
          <h2 id="in-room">{t("waiting.inRoom")}</h2>
          <ul className="seats" aria-labelledby="in-room">
            {view.players.map((p) => (
              <li key={p.seat} className="seat">
                <span className="seat-name">{p.name}</span>
                {p.host && <Badge tone="accent">{t("badge.host")}</Badge>}
                {p.bot && <BotBadge difficulty={p.difficulty} />}
                {p.disconnected && <Badge tone="warn">{t("badge.disconnected")}</Badge>}
                <PointsBadge inMatch={inMatch} score={p.score} points={p.points} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 id="for-next">{t("waiting.next")}</h2>
        <ul className="seats" aria-labelledby="for-next">
          {view.waiting.map((w) => (
            <li key={w.id} className="seat">
              <span className="seat-name">{w.name}</span>
              {w.host && <Badge tone="accent">{t("badge.host")}</Badge>}
              {w.id === view.me && <Badge>{t("badge.you")}</Badge>}
              {w.disconnected && <Badge tone="warn">{t("badge.disconnected")}</Badge>}
              {w.back && <PointsBadge inMatch={inMatch} score={w.score} points={w.points} />}
            </li>
          ))}
        </ul>
      </section>

      {!playing && (
        <NextPlayers
          waiting={view.waiting}
          bots={view.players.filter((p) => p.bot)}
          inMatch={inMatch}
          pickBot={isHost ? pickBot : undefined}
        />
      )}
      {!playing && isHost && (
        <>
          <MatchSetting isHost match={view.match} setMatch={setMatch} />
          <TimerSetting isHost turnSeconds={view.turnSeconds} setTimer={setTimer} />
        </>
      )}

      <div className="actions">
        {!playing && isHost && (
          <>
            <button type="button" className="btn btn-primary" disabled={count < 2} onClick={again}>
              {t(view.match?.winner != null ? "match.new" : "results.playAgain")}
            </button>
            {count < 2 && <p className="hint">{t("results.needBot")}</p>}
            {count < MAX_PLAYERS && <AddBot addBot={addBot} />}
          </>
        )}
        <button
          type="button"
          className="btn"
          aria-haspopup="dialog"
          onClick={(e) => setRulesOpener(e.currentTarget)}
        >
          {t("waiting.rules")}
        </button>
        <button type="button" className="btn btn-quiet" onClick={leaving.open}>
          {t("lobby.leave")}
        </button>
        <ErrorLine code={error} />
      </div>
      {leaving.dialog}
      {rulesOpener && (
        <QuickRules
          returnTo={rulesOpener}
          onClose={() => setRulesOpener(null)}
          onFullRules={props.onFullRules}
          invite={{ code, full: isFull(view) }}
        />
      )}
    </main>
  );
}
