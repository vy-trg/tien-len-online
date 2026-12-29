import type { MouseEvent, ReactNode } from "react";
import { useI18n } from "../i18nContext";
import { LanguageToggle } from "./Common";
import { PauseButton, type PauseControl } from "./PauseButton";

interface Props {
  onHome(event: MouseEvent<HTMLElement>): void;
  /** Shows the ? button. */
  onRules?(event: MouseEvent<HTMLElement>): void;
  /** Only at a table with other people. */
  pause?: PauseControl;
  /** The viewer's points in a match, which have no other place at the table. */
  me?: ReactNode;
  /** The first button goes back to the room instead of Home. */
  toRoom?: boolean;
}

export function TopBar({ onHome, onRules, pause, me, toRoom }: Props) {
  const { t } = useI18n();
  return (
    <div className="top-bar" data-full={pause ? true : undefined}>
      <button type="button" className="bar-button home-button" onClick={onHome}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d={
              toRoom ? "M19 12H5m6-7-7 7 7 7" : "M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6"
            }
          />
        </svg>
        <span>{t(toRoom ? "nav.room" : "nav.home")}</span>
      </button>
      {me}
      <div className="top-bar-tools">
        {pause && <PauseButton {...pause} />}
        {onRules && (
          <button
            type="button"
            className="bar-button icon-button"
            aria-label={t("quick.title")}
            aria-haspopup="dialog"
            onClick={onRules}
          >
            ?
          </button>
        )}
        <LanguageToggle />
      </div>
    </div>
  );
}
