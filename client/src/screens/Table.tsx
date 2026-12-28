import { cardValue, classify, isChop, type Card } from "@tien-len/rules";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CardBack, TableCard } from "../components/Cards";
import { Badge, BotBadge, ErrorLine } from "../components/Common";
import { Hand } from "../components/Hand";
import { useLeaveDialog } from "../components/Leave";
import { QuickRules } from "../components/QuickRules";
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
  shortCard,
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
  /** Practice games only: Home asks, then leaves, and a Hint button shows one legal play. */
  practice?: { onHome(): void; hint(): Card[] | null };
}

/**
 * Says once that an opponent is down to one card. `spokenIn` keeps it in the live region that was
 * readable at that moment, so opening or closing the sheet does not repeat it.
 */
function useOneCardNews(view: StateView, sheetOpen: boolean) {
  const { t } = useI18n();
  const low = view.players.filter((p) => p.seat !== view.seat && p.cardCount === 1);
  const seats = low.map((p) => p.seat).join();
  const before = useRef(seats);
  const [news, setNews] = useState<{ seat: number; spokenIn: "table" | "sheet" } | null>(null);

  useEffect(() => {
    const known = before.current.split(",");
    before.current = seats;
    const fresh = seats.split(",").find((seat) => seat !== "" && !known.includes(seat));
    if (fresh !== undefined) {
      setNews({ seat: Number(fresh), spokenIn: sheetOpen ? "sheet" : "table" });
    }
  }, [seats, sheetOpen]);

  const player = low.find((p) => p.seat === news?.seat);
  const text = player ? t("table.oneCardNews", { name: player.name }) : "";
  return {
    table: news?.spokenIn === "table" ? text : "",
    sheet: news?.spokenIn === "sheet" ? text : "",
    clear: () => setNews(null),
  };
}

export function Table({ view, error, play, pass, practice }: Props) {
  const { t } = useI18n();
  const leaving = useLeaveDialog(practice ? "practice" : "playing", practice?.onHome);
  const [rulesOpener, setRulesOpener] = useState<HTMLElement | null>(null);
  const news = useOneCardNews(view, rulesOpener !== null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  /** The hinted play; null when none was asked for, empty when only passing is left. */
  const [hint, setHint] = useState<Card[] | null>(null);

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
    setHint(null);
    if (await play(selectedCards)) setSelected(new Set());
  }

  function submitPass() {
    setHint(null);
    pass();
  }

  function hintText(cards: readonly Card[]): string {
    const combo = classify(cards);
    if (combo.type === "invalid") return t("practice.hintPass");
    const chop = isChop(table, view.table?.chop ?? false, combo);
    return t("practice.hintPlay", { combo: comboLabel(t, combo, chop) });
  }

  const turnText =
    view.whoseTurn === null
      ? ""
      : myTurn
        ? t("table.turnYou")
        : t("table.turnOther", { name: name(view.whoseTurn) });

  return (
    <main className="screen table-screen">
      <TopBar
        onHome={leaving.open}
        onRules={(e) => {
          news.clear();
          setRulesOpener(e.currentTarget);
        }}
      />
      <p className="sr-only" role="status">
        {news.table}
      </p>
      <Opponents view={view} />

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
              ? view.requiredCard
                ? t("table.emptyLeadRequired", { card: shortCard(view.requiredCard) })
                : t("table.emptyLead")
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
              {hint && selectedCards.length === 0
                ? hintText(hint)
                : selectionHint(t, view, selectedCards)}
              {iPassed && ` · ${t("badge.passed")}`}
            </>
          )}
        </p>

        <Hand
          hand={hand}
          selected={chosen}
          playable={playable}
          requiredCard={view.requiredCard}
          hinted={hint ?? undefined}
          onToggle={toggle}
        />

        {place === 0 && (
          <div className="buttons">
            {practice && (
              <button
                type="button"
                className="btn big"
                disabled={!myTurn}
                onClick={() => {
                  setSelected(new Set());
                  setHint(practice.hint() ?? []);
                }}
              >
                {t("practice.hint")}
              </button>
            )}
            <button
              type="button"
              className="btn big"
              disabled={!myTurn || iPassed}
              onClick={submitPass}
            >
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
      {rulesOpener && (
        <QuickRules
          returnTo={rulesOpener}
          onClose={() => setRulesOpener(null)}
          status={{ turn: turnText, mine: myTurn, news: news.sheet }}
        />
      )}
    </main>
  );
}

export function PlayedCards({ cards }: { cards: readonly Card[] }) {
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

export function Opponents({ view }: { view: StateView }) {
  return (
    <ul className="opponents">
      {opponentsLeftToRight(view.players, view.seat).map((p) => (
        <Opponent key={p.seat} player={p} view={view} />
      ))}
    </ul>
  );
}

function Opponent({ player, view }: { player: PlayerView; view: StateView }) {
  const { t } = useI18n();
  const turn = view.whoseTurn === player.seat;
  const out = view.finishOrder.includes(player.seat);
  const low = player.cardCount === 1;
  return (
    <li
      className="opponent"
      aria-current={turn ? "true" : undefined}
      data-turn={turn || undefined}
      data-low={low || undefined}
    >
      <span className="opponent-name">{player.name}</span>
      <span className="opponent-count">
        {low ? (
          <>
            <svg className="low-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2 1 22h22ZM11 9h2v6h-2Zm0 8h2v2h-2Z" />
            </svg>
            {t("table.oneCardLeft")}
          </>
        ) : (
          <>
            <CardBack />
            {t("table.cardsMany", { count: player.cardCount })}
          </>
        )}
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
