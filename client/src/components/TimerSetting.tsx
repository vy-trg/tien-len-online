import { useI18n } from "../i18nContext";
import type { StateView, TurnSeconds } from "../protocol";
import { RoomSetting } from "./RoomSetting";

const CHOICES: readonly (TurnSeconds | null)[] = [30, 45, 60, null];

interface Props {
  view: StateView;
  setTimer(seconds: TurnSeconds | null): void;
}

export function TimerSetting({ view, setTimer }: Props) {
  const { t } = useI18n();
  return (
    <RoomSetting
      view={view}
      title={t("timer.title")}
      choices={CHOICES}
      value={view.turnSeconds}
      name={(seconds) =>
        seconds === null ? t("timer.off") : t("timer.seconds", { count: seconds })
      }
      choose={(seconds) => setTimer(seconds)}
    />
  );
}
