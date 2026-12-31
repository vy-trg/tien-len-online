import { useState } from "react";
import { useI18n } from "../i18nContext";
import type { Difficulty, WaiterView } from "../protocol";
import { Dialog } from "./Dialog";
import { usePoints } from "./PointsBadge";

interface Bot {
  seat: number;
  name: string;
  difficulty: Difficulty | null;
}

interface Props {
  waiting: readonly WaiterView[];
  /** The bots who are in the room. */
  bots: readonly Bot[];
  inMatch: boolean;
  /** For the host only. */
  pickBot?(waiting: number, seat: number): void;
}

/** Who comes in with the next game, and which bot makes room. The host can choose another one. */
export function NextPlayers({ waiting, bots, inMatch, pickBot }: Props) {
  const { t } = useI18n();
  const points = usePoints(inMatch);
  const [choice, setChoice] = useState<{ id: number; opener: HTMLElement } | null>(null);
  const close = () => setChoice(null);
  // Gone if they left while the dialog was open, or if there is a free seat by now.
  const chosen = waiting.find((w) => w.id === choice?.id && w.replaces !== null);
  if (waiting.length === 0) return null;
  return (
    <>
      <ul className="next-players" aria-label={t("next.label")}>
        {waiting.map((w) => {
          const bot = bots.find((b) => b.seat === w.replaces);
          return (
            <li key={w.id}>
              <p>
                <strong>
                  {t(w.back ? "next.back" : "next.joins", { name: w.name, points: points(w) })}
                </strong>
                <span>
                  {bot
                    ? t("next.takesSeat", { name: w.name, bot: bot.name })
                    : t("next.freeSeat", { name: w.name })}
                </span>
              </p>
              {pickBot && bot && bots.length > 1 && (
                <button
                  type="button"
                  className="btn"
                  aria-haspopup="dialog"
                  aria-label={t("next.changeFor", { name: w.name })}
                  onClick={(e) => setChoice({ id: w.id, opener: e.currentTarget })}
                >
                  {t("next.change")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {pickBot && choice && chosen && (
        <Dialog
          title={t("next.choose", { name: chosen.name })}
          returnTo={choice.opener}
          onClose={close}
        >
          <div className="bot-levels">
            {bots.map((bot) => (
              <button
                key={bot.seat}
                type="button"
                className="btn"
                aria-pressed={bot.seat === chosen.replaces}
                data-autofocus={bot.seat === chosen.replaces || undefined}
                onClick={() => {
                  close();
                  pickBot(chosen.id, bot.seat);
                }}
              >
                {bot.name} · {t(`bot.${bot.difficulty ?? "easy"}`)}
              </button>
            ))}
            <button type="button" className="btn btn-quiet" onClick={close}>
              {t("lobby.cancel")}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
