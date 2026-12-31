import { useI18n } from "../i18nContext";
import type { TurnSeconds } from "../protocol";
import { RoomSetting } from "./RoomSetting";

const CHOICES: readonly (TurnSeconds | null)[] = [30, 45, 60, null];

interface Props {
  isHost: boolean;
  turnSeconds: TurnSeconds | null;
  setTimer(seconds: TurnSeconds | null): void;
}

export function TimerSetting({ isHost, turnSeconds, setTimer }: Props) {
  const { t } = useI18n();
  return (
    <RoomSetting
      isHost={isHost}
      title={t("timer.title")}
      choices={CHOICES}
      value={turnSeconds}
      name={(seconds) =>
        seconds === null ? t("timer.off") : t("timer.seconds", { count: seconds })
      }
      choose={(seconds) => setTimer(seconds)}
    />
  );
}
