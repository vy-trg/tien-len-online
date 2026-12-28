import { cardValue, type Card } from "@tien-len/rules";
import type { CSSProperties } from "react";
import { placeCards } from "../game/hand";
import { TableCard } from "./Cards";
import { useWidth } from "./useWidth";

interface Props {
  rows: readonly (readonly Card[])[];
  caption: string;
  cardWidth?: number;
}

/** Card images with a caption that names every card, so the images themselves are hidden. */
export function Figure({ rows, caption, cardWidth = 52 }: Props) {
  const [ref, width] = useWidth();
  return (
    <figure className="example">
      <div
        ref={ref}
        className="example-rows"
        aria-hidden="true"
        style={{ "--card-w": `${cardWidth}px` } as CSSProperties}
      >
        {rows.map((cards, i) => (
          <div key={i} className="example-cards">
            {placeCards(cards, width, cardWidth).map(({ card, offset }) => (
              <TableCard key={cardValue(card)} card={card} offset={offset} />
            ))}
          </div>
        ))}
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
