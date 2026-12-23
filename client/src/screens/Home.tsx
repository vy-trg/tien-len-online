import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ErrorLine, LanguageToggle } from "../components/Common";
import { Dialog } from "../components/Dialog";
import { useI18n } from "../i18nContext";
import { readStorage, writeStorage } from "../storage";

const NAME_KEY = "tienlen.name";
const CODE_LENGTH = 5;

interface Props {
  create(name: string): Promise<boolean>;
  join(code: string, name: string): Promise<boolean>;
  error: string | null;
  notice: "SESSION_EXPIRED" | null;
  /** The code in an invite link. */
  initialCode?: string;
  /** The player turned the invitation down. */
  onLeaveInvite(): void;
  onRules(): void;
  onTutorial(): void;
}

export function Home({
  create,
  join,
  error,
  notice,
  initialCode = "",
  onLeaveInvite,
  onRules,
  onTutorial,
}: Props) {
  const { t } = useI18n();
  const [name, setName] = useState(() => readStorage(NAME_KEY) ?? "");
  const [code, setCode] = useState(() => cleanCode(initialCode));
  const [invite, setInvite] = useState<"open" | "declined" | null>(() =>
    /^[A-Z0-9]{5}$/i.test(initialCode) ? "open" : null,
  );
  const [checked, setChecked] = useState<"create" | "join" | null>(null);
  /** The last request sent, so the server's answer shows under its button. */
  const [sent, setSent] = useState<"create" | "join">("join");
  /** Set while asking what Create should do with the typed code: where focus returns to. */
  const [asking, setAsking] = useState<HTMLElement | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const errorLine = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) errorLine.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const trimmed = name.trim();
  const nameOk = trimmed.length >= 1 && trimmed.length <= 20;
  const codeOk = code.length === CODE_LENGTH;
  const nameError = checked !== null && !nameOk;

  function hasName(kind: "create" | "join") {
    setChecked(kind);
    if (nameOk) writeStorage(NAME_KEY, trimmed);
    else nameInput.current?.focus();
    return nameOk;
  }

  function submitJoin() {
    if (!hasName("join") || !codeOk) return;
    setSent("join");
    void join(code, trimmed);
  }

  function sendCreate() {
    setSent("create");
    void create(trimmed);
  }

  function submitCreate(from: HTMLElement) {
    if (!hasName("create")) return;
    if (code) setAsking(from);
    else sendCreate();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    // Enter that only confirms what an IME composed. Safari reports it as key code 229.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    // Otherwise the same key press would also press the dialog button that gets focus next.
    event.preventDefault();
    if (codeOk) submitJoin();
    else submitCreate(event.currentTarget);
  }

  function declineInvite() {
    setInvite("declined");
    setCode("");
    setChecked(null);
    onLeaveInvite();
  }

  const nameField = (
    <>
      <label htmlFor="name">{t("home.nameLabel")}</label>
      <input
        ref={nameInput}
        id="name"
        value={name}
        maxLength={20}
        autoComplete="nickname"
        placeholder={t("home.namePlaceholder")}
        aria-invalid={nameError}
        aria-describedby={nameError ? "name-error" : undefined}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {nameError && (
        <p id="name-error" className="field-error">
          {t(checked === "join" ? "home.nameErrorJoin" : "home.nameError")}
        </p>
      )}
    </>
  );

  const codeNote =
    codeOk && !trimmed ? (
      <p id="code-note" className="hint">
        {t("home.nameHint")}
      </p>
    ) : checked === "join" && !codeOk ? (
      <p id="code-note" className="field-error">
        {t("home.codeError")}
      </p>
    ) : null;

  return (
    <main className="screen home">
      <div className="top-bar top-bar-end">
        <LanguageToggle />
      </div>
      <header className="home-head">
        <p className="suits" aria-hidden="true">
          ♠ ♣ ♦ ♥
        </p>
        <h1>{t("app.name")}</h1>
        <p className="tagline">{t("home.tagline")}</p>
      </header>

      {notice && <p className="notice">{t("notice.sessionExpired")}</p>}

      {invite === "open" ? (
        <>
          <section className="panel">
            <h2>{t("home.invited", { code })}</h2>
            {nameField}
            <button type="button" className="btn btn-primary" onClick={submitJoin}>
              {t("home.join")}
            </button>
            <ErrorLine ref={errorLine} code={error} />
          </section>
          <button type="button" className="btn btn-quiet" onClick={declineInvite}>
            {t("home.declineInvite")}
          </button>
        </>
      ) : (
        <>
          <section className="panel">{nameField}</section>
          <button
            key="create" // a new element, not the decline button reused, so that autoFocus works
            type="button"
            className={`btn${codeOk ? "" : " btn-primary"}`}
            // The button that was pressed to get here is gone, so keep keyboard users in place.
            autoFocus={invite === "declined"}
            onClick={(e) => submitCreate(e.currentTarget)}
          >
            {t("home.create")}
          </button>
          {sent === "create" && <ErrorLine ref={errorLine} code={error} />}
          <section className="panel">
            <h2>{t("home.joinHeading")}</h2>
            <label htmlFor="code">{t("home.codeLabel")}</label>
            <input
              id="code"
              className="code-input"
              value={code}
              maxLength={CODE_LENGTH}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t("home.codePlaceholder")}
              aria-invalid={checked === "join" && !codeOk}
              aria-describedby={codeNote ? "code-note" : undefined}
              onChange={(e) => setCode(cleanCode(e.target.value))}
              onKeyDown={onKeyDown}
            />
            <div className="code-note">{codeNote}</div>
            <button
              type="button"
              className={`btn${codeOk ? " btn-primary" : ""}`}
              onClick={submitJoin}
            >
              {t("home.join")}
            </button>
            {sent === "join" && <ErrorLine ref={errorLine} code={error} />}
          </section>
        </>
      )}

      <div className="row">
        <button type="button" className="btn" onClick={onRules}>
          {t("home.howToPlay")}
        </button>
        <button type="button" className="btn" onClick={onTutorial}>
          {t("home.tutorial")}
        </button>
      </div>

      <p className="fine-print">{t("home.noMoney")}</p>

      {asking && (
        <Dialog
          title={codeOk ? t("home.askJoinOrCreate", { code }) : t("home.askCreate")}
          returnTo={asking}
          onClose={() => setAsking(null)}
        >
          {codeOk && (
            <button
              type="button"
              className="btn btn-primary"
              data-autofocus
              onClick={() => {
                setAsking(null);
                submitJoin();
              }}
            >
              {t("home.joinCode", { code })}
            </button>
          )}
          <button
            type="button"
            className={`btn${codeOk ? "" : " btn-primary"}`}
            data-autofocus={codeOk ? undefined : true}
            onClick={() => {
              setAsking(null);
              sendCreate();
            }}
          >
            {t("home.createNew")}
          </button>
          {!codeOk && (
            <button type="button" className="btn" onClick={() => setAsking(null)}>
              {t("home.goBack")}
            </button>
          )}
        </Dialog>
      )}
    </main>
  );
}

const cleanCode = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, CODE_LENGTH);
