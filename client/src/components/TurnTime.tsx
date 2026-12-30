import { useEffect, useState } from "react";
import { useI18n } from "../i18nContext";
import type { StateView } from "../protocol";

const URGENT_SECONDS = 10;

/** Milliseconds left of `remainingMs`, counted from `from`; stands still while `from` is null. */
function useCountdown(remainingMs: number, from: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (from === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [from]);
  // `now` can be older than a state that just arrived.
  return from === null ? remainingMs : Math.max(0, remainingMs - Math.max(0, now - from));
}

interface ClockProps {
  clock: NonNullable<StateView["clock"]>;
  /** When the state arrived; null while the game is paused. */
  from: number | null;
}

/** The time left in a turn. The last 10 seconds get an icon and a heavier look. */
export function Clock({ clock, from }: ClockProps) {
  const left = useCountdown(clock.remainingMs, from);
  const seconds = Math.ceil(left / 1000);
  return (
    <span className="clock" role="timer" data-urgent={seconds <= URGENT_SECONDS || undefined}>
      <svg className="clock-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2 1 22h22ZM11 9h2v6h-2Zm0 8h2v2h-2Z" />
      </svg>
      <span className="clock-number">{seconds}</span>
      <span className="clock-bar" aria-hidden="true">
        <i style={{ transform: `scaleX(${left / clock.totalMs})` }} />
      </span>
    </span>
  );
}

/** The ring around a player whose turn it is; `part` of it is lit, clockwise from the top. */
export function TurnRing({ part }: { part: number }) {
  return (
    <svg className="ring" viewBox="0 0 48 48" aria-hidden="true">
      <circle
        className="ring-time"
        cx="24"
        cy="24"
        r="21.5"
        pathLength="1"
        style={{ strokeDashoffset: 1 - part }}
      />
    </svg>
  );
}

/** The time left as a ring with the seconds in it. The last 10 seconds also get an icon. */
export function RingClock({ clock, from }: ClockProps) {
  const left = useCountdown(clock.remainingMs, from);
  const seconds = Math.ceil(left / 1000);
  return (
    <span className="ring-clock" role="timer" data-urgent={seconds <= URGENT_SECONDS || undefined}>
      <TurnRing part={left / clock.totalMs} />
      {seconds}
      <svg className="ring-warning" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2 1 22h22ZM11 9h2v6h-2Zm0 8h2v2h-2Z" />
      </svg>
    </span>
  );
}

/** "Resumes in 4:32" */
export function PauseTime({ remainingMs, from }: { remainingMs: number; from: number }) {
  const { t } = useI18n();
  const seconds = Math.ceil(useCountdown(remainingMs, from) / 1000);
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return <span className="pause-time">{t("pause.resumesIn", { time })}</span>;
}

/**
 * Tells a screen reader once per own turn that 10 seconds are left. `spokenIn` keeps the text in
 * the live region that was readable then, so opening or closing the sheet does not repeat it.
 */
export function useTimeWarning(view: StateView, clockFrom: number | null, sheetOpen: boolean) {
  const { t } = useI18n();
  const mine = view.whoseTurn === view.seat;
  const [warning, setWarning] = useState<{ seconds: number; spokenIn: "table" | "sheet" } | null>(
    null,
  );
  const said = warning !== null;
  const runsOutAt =
    mine && view.clock && !view.pause && clockFrom !== null
      ? clockFrom + view.clock.remainingMs
      : null;

  useEffect(() => {
    if (!mine) setWarning(null);
  }, [mine]);
  useEffect(() => {
    if (runsOutAt === null || said) return;
    const id = setTimeout(
      () => {
        const seconds = Math.max(0, Math.ceil((runsOutAt - Date.now()) / 1000));
        setWarning({ seconds, spokenIn: sheetOpen ? "sheet" : "table" });
      },
      Math.max(0, runsOutAt - URGENT_SECONDS * 1000 - Date.now()),
    );
    return () => clearTimeout(id);
  }, [runsOutAt, said, sheetOpen]);

  const text = warning ? t("timer.warning", { count: warning.seconds }) : "";
  return {
    table: warning?.spokenIn === "table" ? text : "",
    sheet: warning?.spokenIn === "sheet" ? text : "",
  };
}
