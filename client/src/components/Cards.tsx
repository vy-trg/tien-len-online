import type { Card } from "@tien-len/rules";
import { cardFile } from "../game/hand";
import { cardLabel } from "../i18n";
import { useI18n } from "../i18nContext";

interface HandCardProps {
  card: Card;
  selected: boolean;
  /** Cannot be part of any legal play right now. Still tappable, just less prominent. */
  dimmed: boolean;
  /** The card the first play must include. */
  required: boolean;
  onToggle(): void;
}

export function HandCard({ card, selected, dimmed, required, onToggle }: HandCardProps) {
  const { lang } = useI18n();
  return (
    <button
      type="button"
      className="hand-card"
      aria-label={cardLabel(lang, card)}
      aria-pressed={selected}
      data-dimmed={dimmed || undefined}
      data-required={required || undefined}
      onClick={onToggle}
    >
      <img src={cardFile(card)} alt="" draggable={false} />
    </button>
  );
}

/** A card lying on the table: not interactive. */
export function TableCard({ card }: { card: Card }) {
  const { lang } = useI18n();
  return <img className="table-card" src={cardFile(card)} alt={cardLabel(lang, card)} />;
}

/** Drawn with CSS only; no image file. */
export function CardBack() {
  return <span className="card-back" aria-hidden="true" />;
}
