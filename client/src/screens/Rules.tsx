import type { ReactNode } from "react";
import { Figure } from "../components/Figure";
import { useStage } from "../components/Stage";
import { TopBar } from "../components/TopBar";
import { shortCard } from "../game/hand";
import { BEAT_EXAMPLES, CHOP_EXAMPLES, COMBO_EXAMPLES, type Example } from "../game/rulesExamples";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";

const QUICK_START = [1, 2, 3, 4, 5];

interface Props {
  /** Home, or back to the room when `inRoom`. */
  onHome(): void;
  onTutorial?(): void;
  inRoom?: boolean;
}

export function Rules({ onHome, onTutorial, inRoom }: Props) {
  const { t } = useI18n();
  const { notices } = useStage();

  /** "Pair: 7♠ 7♥" */
  const describe = ({ type, cards }: Example) =>
    t("rules.example", {
      name: t(`rules.combo.${type}` as MessageKey),
      cards: cards.map(shortCard).join(" "),
    });
  const names = ({ cards }: Example) => cards.map(shortCard).join(" ");

  return (
    <main className="screen rules">
      <TopBar onHome={onHome} toRoom={inRoom} />
      <h1 className="screen-title">{t("rules.title")}</h1>

      <section>
        <h2>{t("rules.quickStart.title")}</h2>
        <ul className="quick-list">
          {QUICK_START.map((n) => (
            <li key={n}>{t(`rules.quickStart.${n}` as MessageKey)}</li>
          ))}
        </ul>
      </section>
      <p>{t("rules.thirteen")}</p>

      <Section name="goal" lines={2} />
      <Section name="order" lines={2} />

      <Section name="combos">
        {COMBO_EXAMPLES.map((e) => (
          <div key={e.type} className="rules-combo">
            <h3>{t(`rules.combo.${e.type}` as MessageKey)}</h3>
            <p>{t(`rules.about.${e.type}` as MessageKey)}</p>
            <Figure rows={[e.cards]} caption={describe(e)} />
          </div>
        ))}
      </Section>

      <Section name="beat" lines={2}>
        {BEAT_EXAMPLES.map(({ on, by }) => (
          <Figure
            key={on.type}
            rows={[by.cards, on.cards]}
            caption={t("rules.beaten", { by: names(by), on: names(on) })}
          />
        ))}
      </Section>

      <Section name="chops" lines={7}>
        {CHOP_EXAMPLES.map(({ on, by }) => (
          <Figure
            key={names(by)}
            rows={[by.cards, on.cards]}
            caption={t("rules.chopped", { by: names(by), on: names(on) })}
          />
        ))}
      </Section>

      <Section name="rounds" lines={3} />
      <Section name="leads" lines={3} />
      <Section name="finish" lines={1} />
      <section>
        <h2>{t("rules.money.title")}</h2>
        <p>{t("home.noMoney")}</p>
      </section>

      {onTutorial && (
        <button type="button" className="btn btn-primary" onClick={onTutorial}>
          {t("home.tutorial")}
        </button>
      )}
      {notices}
    </main>
  );
}

/** A heading, its `lines` numbered texts (rules.<name>.1…), then any examples. */
function Section({
  name,
  lines = 0,
  children,
}: {
  name: string;
  lines?: number;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section>
      <h2>{t(`rules.${name}.title` as MessageKey)}</h2>
      {Array.from({ length: lines }, (_, i) => (
        <p key={i}>{t(`rules.${name}.${i + 1}` as MessageKey)}</p>
      ))}
      {children}
    </section>
  );
}
