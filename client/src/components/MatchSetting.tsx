import { useState } from "react";
import { useI18n } from "../i18nContext";
import type { MatchTarget, StateView } from "../protocol";
import { Dialog } from "./Dialog";
import { RoomSetting } from "./RoomSetting";

const CHOICES: readonly (MatchTarget | null)[] = [null, 10];

interface Props {
  isHost: boolean;
  match: StateView["match"];
  setMatch(target: MatchTarget | null): void;
}

/** Whether the room plays a match. Switching it off asks first if there are points to lose. */
export function MatchSetting({ isHost, match, setMatch }: Props) {
  const { t } = useI18n();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const close = () => setOpener(null);
  return (
    <>
      <RoomSetting
        isHost={isHost}
        title={t("match.setting")}
        choices={CHOICES}
        value={match?.target ?? null}
        name={(target) =>
          target === null ? t("match.noLimit") : t("match.pointsMany", { count: target })
        }
        choose={(target, event) => {
          if (target === null && match?.points) setOpener(event.currentTarget);
          else setMatch(target);
        }}
      />
      {opener && (
        <Dialog title={t("match.offTitle")} returnTo={opener} onClose={close}>
          <p>{t("match.offText")}</p>
          <div className="row">
            <button type="button" className="btn btn-primary" data-autofocus onClick={close}>
              {t("match.offCancel")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                close();
                setMatch(null);
              }}
            >
              {t("match.offConfirm")}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
