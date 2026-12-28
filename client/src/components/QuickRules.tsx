import type { Card } from "@tien-len/rules";
import type { ReactNode } from "react";
import { shortCard } from "../game/hand";
import {
  BEAT_EXAMPLES,
  CHOP_TABLE,
  COMBO_EXAMPLES,
  MISTAKES,
  SUIT_EXAMPLE,
} from "../game/rulesExamples";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";
import { Dialog } from "./Dialog";
import { Figure } from "./Figure";

const CARD_WIDTH = 36;
const TIPS = [1, 2, 3, 4];

interface Props {
  /** The ? button, which gets focus back. */
  returnTo: HTMLElement;
  onClose(): void;
  /** During a game only: whose turn it is, and news the screen behind would announce. */
  status?: { turn: string; mine: boolean; news: string };
  /** Only where leaving the screen interrupts nothing. */
  onFullRules?(): void;
}

/** A short version of the rules on top of the current screen, which stays mounted. */
export function QuickRules({ returnTo, onClose, status, onFullRules }: Props) {
  const { t } = useI18n();
  const names = (cards: readonly Card[]) => cards.map(shortCard).join(" ");
  const pairs = BEAT_EXAMPLES.find((e) => e.on.type === "pair");

  return (
    <Dialog title={t("quick.title")} returnTo={returnTo} onClose={onClose} sheet>
      {status && (
        <div className="sheet-status" data-mine={status.mine || undefined}>
          <p role="status">{status.turn}</p>
          {status.mine && (
            <button type="button" className="btn" onClick={onClose}>
              {t("quick.back")}
            </button>
          )}
          <p className="sr-only" role="status">
            {status.news}
          </p>
        </div>
      )}
      {/* Focusable, so the keyboard can scroll it. */}
      <div className="sheet-body" tabIndex={0} role="region" aria-label={t("quick.title")}>
        <Part title={t("quick.goal.title")}>
          <p>{t("rules.goal.1")}</p>
          <p>{t("rules.order.1")}</p>
          <p>{t("quick.suits")}</p>
          <Figure
            rows={[SUIT_EXAMPLE]}
            caption={SUIT_EXAMPLE.map(shortCard).join(" < ")}
            cardWidth={CARD_WIDTH}
          />
        </Part>

        <Part title={t("rules.combos.title")}>
          <ul className="quick-combos">
            {COMBO_EXAMPLES.map(({ type, cards }) => (
              <li key={type}>
                <strong>{t(`rules.combo.${type}` as MessageKey)}</strong>
                <p>{t(`rules.about.${type}` as MessageKey)}</p>
                <Figure rows={[cards]} caption={names(cards)} cardWidth={CARD_WIDTH} />
              </li>
            ))}
          </ul>
        </Part>

        <Part title={t("quick.beat.title")}>
          <p>{t("rules.beat.1")}</p>
          <p>{t("rules.beat.2")}</p>
          {pairs && (
            <Figure
              rows={[pairs.by.cards, pairs.on.cards]}
              caption={t("rules.beaten", {
                by: names(pairs.by.cards),
                on: names(pairs.on.cards),
              })}
              cardWidth={CARD_WIDTH}
            />
          )}
          <p>{t("quick.pass")}</p>
          <p>{t("quick.lead")}</p>
          <p>{t("quick.firstLead")}</p>
        </Part>

        <Part title={t("quick.chops.title")}>
          <table className="chop-table">
            <thead>
              <tr>
                <th scope="col">{t("quick.chops.with")}</th>
                <th scope="col">{t("quick.chops.what")}</th>
              </tr>
            </thead>
            <tbody>
              {CHOP_TABLE.map(({ id, by, chops }) => (
                <tr key={id}>
                  <th scope="row">
                    {t(`quick.chop.${id}`)}
                    <Figure rows={[by.cards]} caption={names(by.cards)} cardWidth={28} />
                  </th>
                  <td>
                    <ul>
                      {chops.map((target) => (
                        <li key={target}>{t(`quick.chop.${target}`)}</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>{t("rules.chops.5")}</p>
          <p>{t("rules.chops.7")}</p>
        </Part>

        <Part title={t("quick.mistakes.title")}>
          <ul className="quick-list">
            <li>
              {t("quick.mistakes.length")}
              <Figure
                rows={[MISTAKES.length.by.cards, MISTAKES.length.on.cards]}
                caption={t("quick.notBeaten", {
                  by: names(MISTAKES.length.by.cards),
                  on: names(MISTAKES.length.on.cards),
                })}
                cardWidth={CARD_WIDTH}
              />
            </li>
            <li>
              {t("quick.mistakes.two")}
              <Figure
                rows={[MISTAKES.two]}
                caption={t("quick.notStraight", { cards: names(MISTAKES.two) })}
                cardWidth={CARD_WIDTH}
              />
            </li>
            <li>{t("quick.mistakes.pass")}</li>
            <li>
              {t("quick.mistakes.four")}
              <Figure
                rows={[MISTAKES.four.by.cards, MISTAKES.four.on.cards]}
                caption={t("quick.notBeaten", {
                  by: names(MISTAKES.four.by.cards),
                  on: names(MISTAKES.four.on.cards),
                })}
                cardWidth={CARD_WIDTH}
              />
            </li>
          </ul>
        </Part>

        <Part title={t("quick.tips.title")}>
          <ul className="quick-list">
            {TIPS.map((n) => (
              <li key={n}>{t(`quick.tips.${n}` as MessageKey)}</li>
            ))}
          </ul>
        </Part>

        {onFullRules && (
          <button type="button" className="btn" onClick={onFullRules}>
            {t("quick.full")}
          </button>
        )}
      </div>
    </Dialog>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
