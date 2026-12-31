import { useState, type MouseEvent } from "react";
import { useI18n } from "../i18nContext";
import type { MessageKey } from "../i18n";
import type { StateView, WaitingView } from "../protocol";
import { Dialog } from "./Dialog";

export type LeaveCase =
  "lobby" | "results" | "closes" | "playing" | "playingOut" | "waiting" | "practice";

/** What leaving means now. The server closes a room once no human is left in it. */
export function leaveCase(view: StateView): LeaveCase {
  const others = view.players.some((p) => p.seat !== view.seat && !p.bot && !p.left);
  if (!others && view.waiting.length === 0) return "closes";
  if (view.phase === "playing") {
    return view.finishOrder.includes(view.seat) ? "playingOut" : "playing";
  }
  return view.phase === "lobby" ? "lobby" : "results";
}

export const waiterLeaveCase = ({ players, waiting }: WaitingView): LeaveCase =>
  players.some((p) => !p.bot) || waiting.length > 1 ? "waiting" : "closes";

/** The confirm dialog behind every Home and Leave button. */
export function useLeaveDialog(
  kind: LeaveCase,
  onLeave: () => void,
  stay: MessageKey = "leave.stay",
) {
  const { t } = useI18n();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const close = () => setOpener(null);

  const dialog = opener && (
    <Dialog
      title={t(kind === "practice" ? "leave.practiceTitle" : "leave.title")}
      returnTo={opener}
      onClose={close}
    >
      <p>{t(`leave.${kind}` as MessageKey)}</p>
      <div className="row">
        <button type="button" className="btn btn-primary" data-autofocus onClick={close}>
          {t(stay)}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            close();
            onLeave();
          }}
        >
          {t(kind === "practice" ? "leave.practiceLeave" : "leave.leave")}
        </button>
      </div>
    </Dialog>
  );

  return { open: (e: MouseEvent<HTMLElement>) => setOpener(e.currentTarget), dialog };
}
