import { useState } from "react";
import { useI18n } from "../i18nContext";
import type { Difficulty } from "../protocol";
import { Dialog } from "./Dialog";

const LEVELS: Difficulty[] = ["easy", "medium", "hard"];

/** The host's button for a free seat, and the dialog that asks for the bot's level. */
export function AddBot({
  disabled,
  addBot,
}: {
  disabled?: boolean;
  addBot(difficulty: Difficulty): void;
}) {
  const { t } = useI18n();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const close = () => setOpener(null);
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={(e) => setOpener(e.currentTarget)}
      >
        {t("lobby.addBot")}
      </button>
      {opener && (
        <Dialog title={t("lobby.addBot")} returnTo={opener} onClose={close}>
          <div className="bot-levels">
            {LEVELS.map((level, i) => (
              <button
                key={level}
                type="button"
                className="btn"
                data-autofocus={i === 0 || undefined}
                onClick={() => {
                  close();
                  addBot(level);
                }}
              >
                {t(`bot.${level}`)}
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
