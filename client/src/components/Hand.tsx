import { cardValue, type Card } from "@tien-len/rules";
import { useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { CARD_RATIO, cardWidths, placeCards } from "../game/hand";
import { useI18n } from "../i18nContext";
import { HandCard } from "./Cards";
import { useStage } from "./Stage";
import { useWidth } from "./useWidth";

/** Above the cards for a selected one, and below for the dot of a playable one (see .hand). */
const LIFT_ROOM = 32;

interface Props {
  /** Sorted low to high. */
  hand: readonly Card[];
  selected: ReadonlySet<number>;
  playable: ReadonlySet<number> | null;
  requiredCard: Card | null;
  /** Cards to point out as a suggestion. */
  hinted?: readonly Card[];
  onToggle(card: Card): void;
  /** The cards also shrink to the height the layout gives them. */
  fit?: boolean;
}

/** One row of cards. Tap toggles a card; swiping toggles every card the finger passes, once. */
export function Hand({ hand, selected, playable, requiredCard, hinted, onToggle, fit }: Props) {
  const { t } = useI18n();
  const { rotated } = useStage();
  const [ref, width, height] = useWidth();
  const [touched, setTouched] = useState<number | null>(null);
  const swipe = useRef<{ index: number; done: Set<number> } | null>(null);
  /** The pointer already toggled the card, so the click that follows must not. */
  const skipClick = useRef(false);
  const widest = cardWidths(width).hand;
  const cardWidth = fit ? Math.min(widest, Math.floor((height - LIFT_ROOM) / CARD_RATIO)) : widest;

  /** By position, not by event target: a touch keeps reporting the card it started on. */
  function indexAt(event: PointerEvent): number {
    const row = ref.current;
    if (!row) return -1;
    const box = row.getBoundingClientRect();
    // On a rotated table the row runs down the screen, with its top on the right.
    const { clientX, clientY } = event;
    const [along, across] = rotated ? [clientY, clientX] : [clientX, clientY];
    const [from, to] = rotated ? [box.left, box.right] : [box.top, box.bottom];
    if (across < from || across > to) return -1;
    const start = (card: Element) => card.getBoundingClientRect()[rotated ? "top" : "left"];
    return [...row.children].filter((card) => start(card) <= along).length - 1;
  }

  function enter(index: number) {
    const card = hand[index];
    if (!swipe.current || !card) return;
    swipe.current.index = index;
    if (swipe.current.done.has(cardValue(card))) return;
    swipe.current.done.add(cardValue(card));
    onToggle(card);
  }

  function onPointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    if (!(event.target as Element).closest(".hand-card")) return;
    const index = indexAt(event);
    if (index < 0) return;
    swipe.current = { index, done: new Set() };
    skipClick.current = true;
    enter(index);
    setTouched(index);
  }

  function onPointerMove(event: PointerEvent) {
    if (!swipe.current || !event.isPrimary) return;
    const to = indexAt(event);
    setTouched(to < 0 ? null : to);
    if (to < 0) return;
    // A fast finger can jump over cards between two events; include those too.
    while (swipe.current.index !== to && hand[swipe.current.index]) {
      enter(swipe.current.index + Math.sign(to - swipe.current.index));
    }
  }

  function end() {
    swipe.current = null;
    setTouched(null);
  }

  function onClick(event: MouseEvent, card: Card) {
    const skip = skipClick.current && event.detail !== 0;
    skipClick.current = false;
    // Keyboards and some screen readers send only a click.
    if (!skip) onToggle(card);
  }

  return (
    <div
      ref={ref}
      className="hand"
      role="group"
      aria-label={t("table.yourHand")}
      style={{ "--card-w": `${cardWidth}px` } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerLeave={end}
    >
      {placeCards(hand, width, cardWidth).map(({ card, offset }, i) => (
        <HandCard
          key={cardValue(card)}
          card={card}
          offset={offset}
          selected={selected.has(cardValue(card))}
          playable={playable?.has(cardValue(card)) ?? false}
          required={requiredCard !== null && cardValue(requiredCard) === cardValue(card)}
          hinted={hinted?.some((c) => cardValue(c) === cardValue(card)) ?? false}
          touched={i === touched}
          onClick={(e) => onClick(e, card)}
        />
      ))}
    </div>
  );
}
