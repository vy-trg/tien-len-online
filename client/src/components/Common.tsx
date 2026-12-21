import { errorMessage } from "../i18n";
import { useI18n } from "../i18nContext";

export function LanguageToggle() {
  const { lang, setLang, t } = useI18n();
  const other = lang === "en" ? "vi" : "en";
  return (
    <button
      type="button"
      className="lang-toggle"
      aria-label={t("lang.switch")}
      onClick={() => setLang(other)}
    >
      <span lang={other}>{t("lang.otherName")}</span>
    </button>
  );
}

/** The reason an action failed. Stays until the next action; it is not a toast. */
export function ErrorLine({ code }: { code: string | null }) {
  const { lang } = useI18n();
  return (
    <p className="reason" role="alert" data-empty={code === null || undefined}>
      {code === null ? "" : errorMessage(lang, code)}
    </p>
  );
}

export function ConnectionBanner({
  visible,
  kicked,
  onReconnect,
}: {
  visible: boolean;
  kicked: boolean;
  onReconnect(): void;
}) {
  const { t } = useI18n();
  if (!visible) return null;
  return (
    <div className="banner" role="status">
      <span>{kicked ? t("banner.kicked") : t("banner.reconnecting")}</span>
      {kicked && (
        <button type="button" className="btn btn-small" onClick={onReconnect}>
          {t("banner.reconnect")}
        </button>
      )}
    </div>
  );
}

export function Badge({ children, tone }: { children: string; tone?: "warn" | "accent" }) {
  return <span className={`badge${tone ? ` badge-${tone}` : ""}`}>{children}</span>;
}
