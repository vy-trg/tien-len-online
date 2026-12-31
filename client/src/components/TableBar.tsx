import type { MouseEvent } from "react";
import { useI18n } from "../i18nContext";
import { PauseButton, type PauseControl } from "./PauseButton";
import { useSound } from "./Sound";
import { useStage } from "./Stage";

interface Props {
  onHome(event: MouseEvent<HTMLElement>): void;
  onRules(event: MouseEvent<HTMLElement>): void;
  /** Only at a table with other people. */
  pause?: PauseControl;
}

/** The top bar of a running game: icons only, to leave room for the player at the top. */
export function TableBar({ onHome, onRules, pause }: Props) {
  const { t, lang, setLang } = useI18n();
  const { layout, canSwitch, toggle } = useStage();
  const sound = useSound();
  const other = layout === "landscape" ? "portrait" : "landscape";
  const direction = t(`direction.${other}`);
  return (
    <div className="table-bar">
      <div className="top-bar-tools">
        <button
          type="button"
          className="bar-button icon-button"
          aria-label={t("nav.home")}
          onClick={onHome}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6" />
          </svg>
        </button>
        {pause && <PauseButton {...pause} />}
        <button
          type="button"
          className="bar-button icon-button"
          aria-label={t("quick.title")}
          aria-haspopup="dialog"
          onClick={onRules}
        >
          ?
        </button>
      </div>
      <div className="top-bar-tools">
        {canSwitch && (
          <button
            type="button"
            className="bar-button direction-button"
            aria-label={`${t("direction.label")}: ${direction}`}
            onClick={toggle}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {other === "portrait" ? (
                <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
              ) : (
                <rect x="2.5" y="7" width="19" height="10" rx="2.5" />
              )}
            </svg>
            <span className="direction-name">{direction}</span>
          </button>
        )}
        <button
          type="button"
          className="bar-button icon-button"
          aria-label={t("sound.label")}
          aria-pressed={sound.on}
          onClick={sound.toggle}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9.5v5h3.5L12 19V5L7.5 9.5Z" />
            <path
              d={
                sound.on
                  ? "M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"
                  : "m16 9.5 5 5m0-5-5 5"
              }
            />
          </svg>
        </button>
        <button
          type="button"
          className="bar-button icon-button language-button"
          aria-label={`${lang.toUpperCase()} · ${t("lang.label")}`}
          onClick={() => setLang(lang === "en" ? "vi" : "en")}
        >
          {lang.toUpperCase()}
        </button>
      </div>
    </div>
  );
}
