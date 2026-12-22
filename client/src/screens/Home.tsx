import { useState } from "react";
import { LanguageToggle } from "../components/Common";
import { ErrorLine } from "../components/Common";
import { useI18n } from "../i18nContext";
import { readStorage, writeStorage } from "../storage";

const NAME_KEY = "tienlen.name";
const CODE_LENGTH = 5;

interface Props {
  create(name: string): Promise<boolean>;
  join(code: string, name: string): Promise<boolean>;
  error: string | null;
  notice: "SESSION_EXPIRED" | null;
  initialCode?: string;
  onRules(): void;
  onTutorial(): void;
}

export function Home({
  create,
  join,
  error,
  notice,
  initialCode = "",
  onRules,
  onTutorial,
}: Props) {
  const { t } = useI18n();
  const [name, setName] = useState(() => readStorage(NAME_KEY) ?? "");
  const [code, setCode] = useState(() => cleanCode(initialCode));
  const [checked, setChecked] = useState<"create" | "join" | null>(null);

  const trimmed = name.trim();
  const nameOk = trimmed.length >= 1 && trimmed.length <= 20;
  const codeOk = code.length === CODE_LENGTH;

  function submit(kind: "create" | "join") {
    setChecked(kind);
    if (!nameOk || (kind === "join" && !codeOk)) return;
    writeStorage(NAME_KEY, trimmed);
    void (kind === "create" ? create(trimmed) : join(code, trimmed));
  }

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

      <section className="panel">
        <label htmlFor="name">{t("home.nameLabel")}</label>
        <input
          id="name"
          value={name}
          maxLength={20}
          autoComplete="nickname"
          placeholder={t("home.namePlaceholder")}
          aria-invalid={checked !== null && !nameOk}
          aria-describedby={checked !== null && !nameOk ? "name-error" : undefined}
          onChange={(e) => setName(e.target.value)}
        />
        {checked !== null && !nameOk && (
          <p id="name-error" className="field-error">
            {t("home.nameError")}
          </p>
        )}
        <button type="button" className="btn btn-primary" onClick={() => submit("create")}>
          {t("home.create")}
        </button>
      </section>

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
          aria-describedby={checked === "join" && !codeOk ? "code-error" : undefined}
          onChange={(e) => setCode(cleanCode(e.target.value))}
        />
        {checked === "join" && !codeOk && (
          <p id="code-error" className="field-error">
            {t("home.codeError")}
          </p>
        )}
        <button type="button" className="btn" onClick={() => submit("join")}>
          {t("home.join")}
        </button>
      </section>

      <div className="row">
        <button type="button" className="btn" onClick={onRules}>
          {t("home.howToPlay")}
        </button>
        <button type="button" className="btn" onClick={onTutorial}>
          {t("home.tutorial")}
        </button>
      </div>

      <ErrorLine code={error} />
      <p className="fine-print">{t("home.noMoney")}</p>
    </main>
  );
}

const cleanCode = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, CODE_LENGTH);
