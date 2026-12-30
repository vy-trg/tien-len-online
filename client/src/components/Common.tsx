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

/** What is wrong with the connection, and what the player can do about it, if anything. */
export interface Connection {
  text: string;
  onReconnect?(): void;
}

export function ConnectionBanner({ connection }: { connection: Connection | null }) {
  const { t } = useI18n();
  if (!connection) return null;
  return (
    <div className="banner" role="status">
      <span>{connection.text}</span>
      {connection.onReconnect && (
        <button type="button" className="btn btn-small" onClick={connection.onReconnect}>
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

export function Badge({ children, tone }: { children: string; tone?: "warn" | "accent" }) {
  return <span className={`badge${tone ? ` badge-${tone}` : ""}`}>{children}</span>;
}

/** "Bot · Hard". Bots from logs written before levels existed play as easy. */
export function BotBadge({ difficulty }: { difficulty: Difficulty | null }) {
  const { t } = useI18n();
  return <Badge>{t("badge.botLevel", { level: t(`bot.${difficulty ?? "easy"}`) })}</Badge>;
}
