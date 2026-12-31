import { useState } from "react";
import { copyText } from "../lib/clipboard";
import { useI18n } from "../i18nContext";
import { QrCode } from "./QrCode";

export const inviteLink = (code: string) => `${location.origin}/?room=${code}`;

/** The room code with every way to pass it on. */
export function InviteCard({ code }: { code: string }) {
  const { t } = useI18n();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const link = inviteLink(code);

  async function copy() {
    setCopyState((await copyText(code)) ? "copied" : "failed");
  }

  async function share() {
    const text = t("lobby.shareText", { code });
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t("app.name"), text, url: link });
      } catch {
        // The player closed the share sheet.
      }
      return;
    }
    setCopyState((await copyText(`${text} ${link}`)) ? "copied" : "failed");
  }

  return (
    <div className="code-card">
      <div className="code-card-body">
        <div className="code-side">
          <p className="label">{t("lobby.codeLabel")}</p>
          <p className="room-code" data-testid="room-code">
            {code}
          </p>
          <button type="button" className="btn" onClick={copy}>
            {t("lobby.copy")}
          </button>
          <button type="button" className="btn" onClick={share}>
            {t("lobby.share")}
          </button>
        </div>
        <div className="qr-side">
          <QrCode text={link} label={t("invite.qrLabel", { code })} />
          <p className="hint">{t("invite.scan")}</p>
        </div>
      </div>
      <p className="hint" role="status">
        {copyState === "copied" && t("lobby.copied")}
        {copyState === "failed" && t("lobby.copyFailed")}
      </p>
    </div>
  );
}

export interface Invite {
  code: string;
  /** Four people are in the room, so nobody else can join. */
  full: boolean;
}

/** The card for a room in which a game has started. */
export function InviteMore({ code, full }: Invite) {
  const { t } = useI18n();
  if (full) return <p>{t("invite.full")}</p>;
  return (
    <>
      <p className="hint">{t("invite.fromNext")}</p>
      <InviteCard code={code} />
    </>
  );
}
