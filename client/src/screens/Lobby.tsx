import { useRef, useState } from "react";
import { Badge, BotBadge, ErrorLine } from "../components/Common";
import { Dialog } from "../components/Dialog";
import { leaveCase, useLeaveDialog } from "../components/Leave";
import { MatchSetting } from "../components/MatchSetting";
import { QuickRules } from "../components/QuickRules";
import { TimerSetting } from "../components/TimerSetting";
import { TopBar } from "../components/TopBar";
import { copyText } from "../lib/clipboard";
import { useI18n } from "../i18nContext";
import type { Difficulty, MatchTarget, StateView, TurnSeconds } from "../protocol";

const MAX_PLAYERS = 4;
const LEVELS: Difficulty[] = ["easy", "medium", "hard"];

interface Props {
  view: StateView;
  code: string;
  error: string | null;
  addBot(difficulty: Difficulty): void;
  start(): void;
  leave(): void;
  setTimer(seconds: TurnSeconds | null): void;
  setMatch(target: MatchTarget | null): void;
  onFullRules?(): void;
}

export function Lobby({
  view,
  code,
  error,
  addBot,
  start,
  leave,
  setTimer,
  setMatch,
  onFullRules,
}: Props) {
  const { t } = useI18n();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const leaving = useLeaveDialog(leaveCase(view), leave);
  const [rulesOpener, setRulesOpener] = useState<HTMLElement | null>(null);
  const [botMenu, setBotMenu] = useState(false);
  const addBotButton = useRef<HTMLButtonElement>(null);
  const isHost = view.host === view.seat;
  const full = view.players.length >= MAX_PLAYERS;
  const enough = view.players.length >= 2;
  const link = `${location.origin}/?room=${code}`;

  async function copy() {
    setCopyState((await copyText(code)) ? "copied" : "failed");
  }

  async function share() {
    const text = t("lobby.shareText", { code });
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t("app.name"), text, url: link });
      } catch {
        // The player closed the share sheet.
      }
      return;
    }
    setCopyState((await copyText(`${text} ${link}`)) ? "copied" : "failed");
  }

  return (
    <main className="screen lobby">
      <TopBar onHome={leaving.open} onRules={(e) => setRulesOpener(e.currentTarget)} />
      <h1 className="screen-title">{t("lobby.title")}</h1>

      <section className="code-card">
        <p className="label">{t("lobby.codeLabel")}</p>
        <p className="room-code" data-testid="room-code">
          {code}
        </p>
        <div className="row">
          <button type="button" className="btn" onClick={copy}>
            {t("lobby.copy")}
          </button>
          <button type="button" className="btn" onClick={share}>
            {t("lobby.share")}
          </button>
        </div>
        <p className="hint" role="status">
          {copyState === "copied" && t("lobby.copied")}
          {copyState === "failed" && t("lobby.copyFailed")}
        </p>
      </section>

      <section>
        <h2>{t("lobby.seats")}</h2>
        <ul className="seats">
          {Array.from({ length: MAX_PLAYERS }, (_, seat) => {
            const player = view.players[seat];
            if (!player) {
              return (
                <li key={seat} className="seat seat-empty">
                  {t("lobby.emptySeat")}
                </li>
              );
            }
            return (
              <li key={seat} className="seat">
                <span className="seat-name">{player.name}</span>
                {seat === view.host && <Badge tone="accent">{t("badge.host")}</Badge>}
                {seat === view.seat && <Badge>{t("badge.you")}</Badge>}
                {player.bot && <BotBadge difficulty={player.difficulty} />}
                {view.disconnected.includes(seat) && (
                  <Badge tone="warn">{t("badge.disconnected")}</Badge>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <MatchSetting view={view} setMatch={setMatch} />
      <TimerSetting view={view} setTimer={setTimer} />

      <div className="actions">
        {isHost ? (
          <>
            <button type="button" className="btn btn-primary" disabled={!enough} onClick={start}>
              {t("lobby.start")}
            </button>
            <button
              ref={addBotButton}
              type="button"
              className="btn"
              disabled={full}
              aria-haspopup="dialog"
              onClick={() => setBotMenu(true)}
            >
              {t("lobby.addBot")}
            </button>
            {!enough && <p className="hint">{t("lobby.needTwo")}</p>}
          </>
        ) : (
          <p className="hint">{t("lobby.waitHost")}</p>
        )}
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
          onFullRules={onFullRules}
        />
      )}
      {botMenu && addBotButton.current && (
        <Dialog
          title={t("lobby.addBot")}
          returnTo={addBotButton.current}
          onClose={() => setBotMenu(false)}
        >
          <div className="bot-levels">
            {LEVELS.map((level, i) => (
              <button
                key={level}
                type="button"
                className="btn"
                data-autofocus={i === 0 || undefined}
                onClick={() => {
                  setBotMenu(false);
                  addBot(level);
                }}
              >
                {t(`bot.${level}`)}
              </button>
            ))}
            <button type="button" className="btn btn-quiet" onClick={() => setBotMenu(false)}>
              {t("lobby.cancel")}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
