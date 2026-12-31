import type { MouseEvent } from "react";
import type { Card } from "@tien-len/rules";
import { cardFile } from "../game/hand";
import { cardLabel } from "../i18n";
import { useI18n } from "../i18nContext";

interface HandCardProps {
  card: Card;
  /** Distance to the previous card in px; negative when they overlap. */
  offset: number;
  selected: boolean;
  /** Part of at least one legal play right now. */
  playable: boolean;
  /** The card the first play must include. */
  required: boolean;
  /** Part of the play a hint suggests. */
  hinted: boolean;
  /** Under the finger right now. */
  touched: boolean;
  onClick(event: MouseEvent): void;
}

export function HandCard({
  card,
  offset,
  selected,
  playable,
  required,
  hinted,
  touched,
  onClick,
}: HandCardProps) {
  const { lang, t } = useI18n();
  return (
    <button
      type="button"
      className="hand-card"
      style={{ marginLeft: offset }}
      aria-label={cardLabel(lang, card)}
      aria-description={playable ? t("card.playable") : undefined}
      aria-pressed={selected}
      // Its dot would move up with a selected card, over the next one.
      data-playable={(playable && !selected) || undefined}
      data-required={required || undefined}
      data-hinted={hinted || undefined}
      data-touched={touched || undefined}
      onClick={onClick}
    >
      <img src={cardFile(card)} alt="" draggable={false} />
    </button>
  );
}

/** A card lying on the table: not interactive. */
export function TableCard({ card, offset }: { card: Card; offset: number }) {
  const { lang } = useI18n();
  return (
    <img
      className="table-card"
      style={{ marginLeft: offset }}
      src={cardFile(card)}
      alt={cardLabel(lang, card)}
    />
  );
}

/** The lotus of /cards/back.svg, set in the CSS. */
export function CardBack() {
  return <span className="card-back" aria-hidden="true" />;
}
