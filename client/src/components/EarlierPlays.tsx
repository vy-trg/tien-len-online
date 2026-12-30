import { cardValue, type Card } from "@tien-len/rules";
import type { CSSProperties } from "react";
import { rankText, sortHand, suitSymbol } from "../game/hand";
import { fitRound } from "../game/seats";
import { cardLabel } from "../i18n";
import { useI18n } from "../i18nContext";
import { useWidth } from "./useWidth";

/** What was played earlier in this round, small and oldest first. Says nothing about who. */
export function EarlierPlays({ round }: { round: readonly (readonly Card[])[] }) {
  const { lang, t } = useI18n();
  const [ref, width, height] = useWidth();
  const { cardWidth, skip } = fitRound(
    round.map((cards) => cards.length),
    // The measured size is rounded, perhaps up; a card too wide by a fraction would wrap.
    width - 1,
    height - 1,
  );
  return (
    <div
      ref={ref}
      className="earlier"
      role="group"
      aria-label={t("table.earlier")}
      style={{ "--mini-w": `${cardWidth}px` } as CSSProperties}
    >
      {round.slice(skip).map((play) => {
        const cards = sortHand(play);
        return (
          <span
            key={cards.map(cardValue).join()}
            className="earlier-play"
            role="img"
            aria-label={cards.map((c) => cardLabel(lang, c)).join(", ")}
          >
            {cards.map((c) => (
              <span key={cardValue(c)} className="mini-card" data-red={c.suit > 1 || undefined}>
                <b>{rankText(c.rank)}</b>
                <i>{suitSymbol(c.suit)}</i>
              </span>
            ))}
          </span>
        );
      })}
    </div>
  );
}
