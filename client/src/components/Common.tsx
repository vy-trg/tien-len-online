import type { ReactNode, Ref } from "react";
import { errorMessage, type Lang } from "../i18n";
import { useI18n } from "../i18nContext";
import type { Difficulty } from "../protocol";

const LANGUAGES: readonly Lang[] = ["en", "vi"];

export function LanguageToggle() {
  const { lang, setLang, t } = useI18n();
  return (
    <div className="lang-toggle" role="group" aria-label={t("lang.label")}>
      {LANGUAGES.map((l) => (
        <button key={l} type="button" aria-pressed={l === lang} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/** The reason an action failed. Stays until the next action; it is not a toast. */
export function ErrorLine({ code, ref }: { code: string | null; ref?: Ref<HTMLParagraphElement> }) {
  const { lang } = useI18n();
  return (
    <p ref={ref} className="reason" role="alert" data-empty={code === null || undefined}>
      {code === null ? "" : errorMessage(lang, code)}
    </p>
  );
}

export function ConnectionBanner({
  visible,
  status,
  onReconnect,
}: {
  visible: boolean;
  status: "kicked" | "waking" | "reconnecting" | "connecting";
  onReconnect(): void;
}) {
  const { t } = useI18n();
  if (!visible) return null;
  return (
    <div className="banner" role="status">
      <span>{t(`banner.${status}`)}</span>
      {status === "kicked" && (
        <button type="button" className="btn btn-small" onClick={onReconnect}>
          {t("banner.reconnect")}
        </button>
      )}
    </div>
  );
}

export function Toast({ children }: { children: ReactNode }) {
  return (
    <div className="toast" role="status">
      {children}
    </div>
  );
}

export function ReconnectedToast({ visible }: { visible: boolean }) {
  const { t } = useI18n();
  return visible ? <Toast>{t("toast.reconnected")}</Toast> : null;
}

export function Badge({ children, tone }: { children: string; tone?: "warn" | "accent" }) {
  return <span className={`badge${tone ? ` badge-${tone}` : ""}`}>{children}</span>;
}

/** "Bot · Hard". Bots from logs written before levels existed play as easy. */
export function BotBadge({ difficulty }: { difficulty: Difficulty | null }) {
  const { t } = useI18n();
  return <Badge>{t("badge.botLevel", { level: t(`bot.${difficulty ?? "easy"}`) })}</Badge>;
}
