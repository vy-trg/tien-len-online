import type { MouseEvent } from "react";
import { useI18n } from "../i18nContext";
import { LanguageToggle } from "./Common";

interface Props {
  onHome(event: MouseEvent<HTMLElement>): void;
}

export function TopBar({ onHome }: Props) {
  const { t } = useI18n();
  return (
    <div className="top-bar">
      <button type="button" className="bar-button" onClick={onHome}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6" />
        </svg>
        {t("nav.home")}
      </button>
      <LanguageToggle />
    </div>
  );
}
