import { useId } from "react";
import { useI18n } from "../i18nContext";
import type { StateView, TurnSeconds } from "../protocol";

const CHOICES: readonly (TurnSeconds | null)[] = [30, 45, 60, null];

interface Props {
  view: StateView;
  setTimer(seconds: TurnSeconds | null): void;
}

/** Time per turn: the host chooses, everyone else sees the choice. */
export function TimerSetting({ view, setTimer }: Props) {
  const { t } = useI18n();
  const labelId = useId();
  const name = (seconds: TurnSeconds | null) =>
    seconds === null ? t("timer.off") : t("timer.seconds", { count: seconds });

  if (view.host !== view.seat) {
    return (
      <p className="timer-setting">
        {`${t("timer.title")}: `}
        {name(view.turnSeconds)}
      </p>
    );
  }
  return (
    <div className="timer-setting" role="group" aria-labelledby={labelId}>
      <span id={labelId}>{t("timer.title")}</span>
      <div className="choices">
        {CHOICES.map((seconds) => (
          <button
            key={seconds}
            type="button"
            aria-pressed={seconds === view.turnSeconds}
            onClick={() => setTimer(seconds)}
          >
            {name(seconds)}
          </button>
        ))}
      </div>
    </div>
  );
}
