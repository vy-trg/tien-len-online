import { useI18n } from "../i18nContext";

export interface PauseControl {
  /** Already paused, or the player has no cards. */
  disabled: boolean;
  onPause(): void;
}

/** aria-disabled instead of disabled, so that keyboard focus stays on it when the pause starts. */
export function PauseButton({ disabled, onPause }: PauseControl) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="bar-button icon-button"
      aria-label={t("pause.pause")}
      aria-disabled={disabled}
      onClick={() => !disabled && onPause()}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 5v14M16 5v14" />
      </svg>
    </button>
  );
}
