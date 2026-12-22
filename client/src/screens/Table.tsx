import { cardValue, type Card } from "@tien-len/rules";
import { useState, type CSSProperties } from "react";
import { CardBack, TableCard } from "../components/Cards";
import { Badge, BotBadge, ErrorLine } from "../components/Common";
import { Hand } from "../components/Hand";
import { useLeaveDialog } from "../components/Leave";
import { TopBar } from "../components/TopBar";
import { useWidth } from "../components/useWidth";
import {
  cardWidths,
  comboLabel,
  isLegalSelection,
  opponentsLeftToRight,
  placeCards,
  playableValues,
  reconcileSelection,
  selectionHint,
  sortHand,
  tableCombo,
} from "../game/hand";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";
import type { PlayerView, StateView } from "../protocol";

interface Props {
  view: StateView;
  error: string | null;
  play(cards: Card[]): Promise<boolean>;
  pass(): void;
}

export function Table({ view, error, play, pass }: Props) {
  const { t } = useI18n();
  const leaving = useLeaveDialog("playing");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const hand = sortHand(view.hand);
  const chosen = reconcileSelection(selected, hand);
  const playable = playableValues(view);
  const myTurn = view.whoseTurn === view.seat;
  const iPassed = view.passed.includes(view.seat);
  const place = view.finishOrder.indexOf(view.seat) + 1;
  const table = tableCombo(view);
  const selectedCards = hand.filter((c) => chosen.has(cardValue(c)));
  const name = (seat: number) => view.players.find((p) => p.seat === seat)?.name ?? "";

  function toggle(card: Card) {
    const value = cardValue(card);
    // Functional update: two quick taps must both count.
    setSelected((previous) => {
      const next = reconcileSelection(previous, hand);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  async function submitPlay() {
    if (await play(selectedCards)) setSelected(new Set());
  }

  const turnText =
    view.whoseTurn === null
      ? ""
      : myTurn
        ? t("table.turnYou")
        : t("table.turnOther", { name: name(view.whoseTurn) });

  return (
    <main className="screen table-screen">
      <TopBar onHome={leaving.open} />
      <ul className="opponents">
        {opponentsLeftToRight(view.players, view.seat).map((p) => (
          <Opponent key={p.seat} player={p} view={view} />
        ))}
      </ul>

      <section className="felt" aria-label={t("app.name")}>
        <p className="turn" role="status" data-mine={myTurn || undefined}>
          {turnText}
        </p>
        {view.table ? (
          <>
            <PlayedCards cards={view.table.cards} />
            <p className="played-by">
              {table &&
                t("table.lastPlay", {
                  name: name(view.table.seat),
                  combo: comboLabel(t, table, view.table.chop),
                })}
            </p>
          </>
        ) : (
          <p className="played-by">
            {myTurn
              ? t("table.emptyLead")
              : t("table.emptyOther", { name: name(view.whoseTurn ?? view.seat) })}
          </p>
        )}
      </section>

      <section className="dock">
        <p className="selection" aria-live="polite">
          {place > 0 ? (
            t("table.finished", { place: t(`results.place.${place}` as MessageKey) })
          ) : (
            <>
              {selectionHint(t, view, selectedCards)}
              {iPassed && ` · ${t("badge.passed")}`}
            </>
          )}
        </p>

        <Hand
          hand={hand}
          selected={chosen}
          playable={playable}
          requiredCard={view.requiredCard}
          onToggle={toggle}
        />

        {place === 0 && (
          <div className="buttons">
            <button type="button" className="btn big" disabled={!myTurn || iPassed} onClick={pass}>
              {t("action.pass")}
            </button>
            <button
              type="button"
              className="btn btn-primary big"
              disabled={!isLegalSelection(view, selectedCards)}
              onClick={submitPlay}
            >
              {t("action.play")}
            </button>
          </div>
        )}
        <ErrorLine code={error} />
      </section>
      {leaving.dialog}
    </main>
  );
}

function PlayedCards({ cards }: { cards: readonly Card[] }) {
  const [ref, width] = useWidth();
  const cardWidth = cardWidths(width).table;
  return (
    <div ref={ref} className="played" style={{ "--card-w": `${cardWidth}px` } as CSSProperties}>
      {placeCards(sortHand(cards), width, cardWidth).map(({ card, offset }) => (
        <TableCard key={cardValue(card)} card={card} offset={offset} />
      ))}
    </div>
  );
}

function Opponent({ player, view }: { player: PlayerView; view: StateView }) {
  const { t } = useI18n();
  const turn = view.whoseTurn === player.seat;
  const out = view.finishOrder.includes(player.seat);
  const countKey: MessageKey = player.cardCount === 1 ? "table.cardsOne" : "table.cardsMany";
  return (
    <li className="opponent" aria-current={turn ? "true" : undefined} data-turn={turn || undefined}>
      <span className="opponent-name">{player.name}</span>
      <span className="opponent-count">
        <CardBack />
        {t(countKey, { count: player.cardCount })}
      </span>
      <span className="badges">
        {player.bot && <BotBadge difficulty={player.difficulty} />}
        {view.passed.includes(player.seat) && <Badge>{t("badge.passed")}</Badge>}
        {view.disconnected.includes(player.seat) && (
          <span
            className="badge badge-warn"
            role="img"
            aria-label={t("badge.disconnected")}
            title={t("badge.disconnected")}
          >
            <span className="label-full">{t("badge.disconnected")}</span>
            <span className="label-short">{t("badge.disconnectedShort")}</span>
          </span>
        )}
        {out && <Badge>{t("badge.finished")}</Badge>}
      </span>
    </li>
  );
}
