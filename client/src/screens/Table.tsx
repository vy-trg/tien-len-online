import { cardValue, classify, isChop, type Card } from "@tien-len/rules";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CardBack, TableCard } from "../components/Cards";
import { Badge, BotBadge, ErrorLine } from "../components/Common";
import { Hand } from "../components/Hand";
import { leaveCase, useLeaveDialog } from "../components/Leave";
import { MatchPoints } from "../components/MatchPoints";
import { QuickRules } from "../components/QuickRules";
import { TopBar } from "../components/TopBar";
import { Clock, PauseTime, useTimeWarning } from "../components/TurnTime";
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
  type Translate,
} from "../game/hand";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";
import type { PlayerView, StateView } from "../protocol";

/** Height of a card image for each px of its width, rounded up. */
const CARD_RATIO = 1.5;

interface Props {
  view: StateView;
  error: string | null;
  play(cards: Card[]): Promise<boolean>;
  pass(): void;
  pause?(): void;
  resume?(): void;
  /** Leaves the room for good. Practice games have their own way out. */
  leave?(): void;
  /** When `view` arrived, or null while it may be out of date; then no countdown is shown. */
  clockFrom?: number | null;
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

export function Table({
  view,
  error,
  play,
  pass,
  pause,
  resume,
  leave,
  clockFrom = null,
  practice,
}: Props) {
  const { t } = useI18n();
  const leaving = useLeaveDialog(
    practice ? "practice" : leaveCase(view),
    () => (practice ? practice.onHome() : leave?.()),
    practice ? "leave.stay" : "leave.keepPlaying",
  );
  const [rulesOpener, setRulesOpener] = useState<HTMLElement | null>(null);
  const news = useOneCardNews(view, rulesOpener !== null);
  const warning = useTimeWarning(view, clockFrom, rulesOpener !== null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  /** The hinted play; null when none was asked for, empty when only passing is left. */
  const [hint, setHint] = useState<Card[] | null>(null);
  /** The automatic play whose note the player has seen: they touched a card after it. */
  const [seenAuto, setSeenAuto] = useState("");
  /** Same for an error, which takes the place of the hint. */
  const [seenError, setSeenError] = useState(false);
  useEffect(() => {
    setSeenError(false);
  }, [error]);

  const hand = sortHand(view.hand);
  const chosen = reconcileSelection(selected, hand);
  const playable = playableValues(view);
  const myTurn = view.whoseTurn === view.seat;
  const iPassed = view.passed.includes(view.seat);
  const place = view.finishOrder.indexOf(view.seat) + 1;
  const table = tableCombo(view);
  const selectedCards = hand.filter((c) => chosen.has(cardValue(c)));
  const name = (seat: number) => view.players.find((p) => p.seat === seat)?.name ?? "";

  const autoId = view.myAuto ? `${view.gameId}/${view.myAuto.count}` : "";
  const autoNote = autoId !== seenAuto ? autoText(t, view.myAuto?.cards ?? null) : null;
  // News about an automatic play takes the place of an older error.
  useEffect(() => {
    if (autoId !== "") setSeenError(true);
  }, [autoId]);

  function toggle(card: Card) {
    const value = cardValue(card);
    setSeenAuto(autoId);
    setSeenError(true);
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

  const showError = error !== null && !seenError;
  const paused = view.pause;
  const myPause = paused?.seat === view.seat;
  const statusText = !paused
    ? turnText
    : myPause
      ? t("pause.byYou")
      : t("pause.by", { name: name(paused.seat) });
  const pauseTime = paused && clockFrom !== null && (
    <PauseTime remainingMs={paused.remainingMs} from={clockFrom} />
  );
  const myClock = !paused && myTurn && view.clock && clockFrom !== null ? view.clock : null;
  const pauseControl = pause && { disabled: paused !== null || place > 0, onPause: pause };

  return (
    <main className="screen table-screen game-screen">
      <TopBar
        onHome={leaving.open}
        me={
          view.match && (
            <span className="named-points">
              {t("badge.you")}
              <MatchPoints view={view} seat={view.seat} />
            </span>
          )
        }
        pause={pauseControl}
        onRules={(e) => {
          news.clear();
          setRulesOpener(e.currentTarget);
        }}
      />
      <p className="sr-only" role="status">
        {news.table}
      </p>
      <p className="sr-only" role="status">
        {warning.table}
      </p>
      <Opponents view={view} clockFrom={clockFrom} />

      <section className="felt" aria-label={t("app.name")}>
        <div className="turn-head" data-paused={paused !== null || undefined}>
          <p className="turn" role="status" data-mine={(myTurn && !paused) || undefined}>
            {statusText}
          </p>
          {/* Always there in an online game, so that nothing moves when a time appears. */}
          {!practice && (
            <div className="turn-time">
              {pauseTime || (myClock && <Clock clock={myClock} from={clockFrom} />)}
            </div>
          )}
        </div>
        {view.table ? (
          <>
            <PlayedCards cards={view.table.cards} fit />
            <p className="played-by">
              {table &&
                t("table.lastPlay", {
                  name: name(view.table.seat),
                  combo: comboLabel(t, table, view.table.chop),
                })}
            </p>
          </>
        ) : (
          <p className="played-by table-empty">
            {myTurn
              ? view.requiredCard
                ? t("table.emptyLeadRequired", { card: shortCard(view.requiredCard) })
                : t("table.emptyLead")
              : t("table.emptyOther", { name: name(view.whoseTurn ?? view.seat) })}
          </p>
        )}
      </section>

      <section className="dock">
        {/* One place of a fixed height for both, so that the cards below never move. */}
        <div className="message">
          {showError && <ErrorLine code={error} />}
          <p className="selection" aria-live="polite" hidden={showError}>
            {autoNote && place === 0 ? (
              autoNote
            ) : place > 0 ? (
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
        </div>

        <Hand
          hand={hand}
          selected={chosen}
          playable={playable}
          requiredCard={view.requiredCard}
          hinted={hint ?? undefined}
          onToggle={toggle}
        />

        {myPause && (
          <div className="buttons">
            <button type="button" className="btn btn-primary big" onClick={resume}>
              {t("pause.resume")}
            </button>
          </div>
        )}
        {place === 0 && !myPause && (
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
              disabled={!myTurn || iPassed || paused !== null}
              onClick={submitPass}
            >
              {t("action.pass")}
            </button>
            <button
              type="button"
              className="btn btn-primary big"
              disabled={paused !== null || !isLegalSelection(view, selectedCards)}
              onClick={submitPlay}
            >
              {t("action.play")}
            </button>
          </div>
        )}
      </section>
      {leaving.dialog}
      {rulesOpener && (
        <QuickRules
          returnTo={rulesOpener}
          onClose={() => setRulesOpener(null)}
          status={{
            text: statusText,
            time: pauseTime || (myClock && <Clock clock={myClock} from={clockFrom} />),
            mine: myTurn && !paused,
            news: [news.sheet, warning.sheet],
            pause: pauseControl,
            onResume: myPause ? resume : undefined,
            error: error === "PAUSE_LIMIT" ? error : null,
          }}
        />
      )}
    </main>
  );
}

/** With `fit`, the cards also shrink to the height the layout gives them. */
export function PlayedCards({ cards, fit }: { cards: readonly Card[]; fit?: boolean }) {
  const [ref, width, height] = useWidth();
  const widest = cardWidths(width).table;
  const cardWidth = fit ? Math.min(widest, Math.floor(height / CARD_RATIO)) : widest;
  return (
    <div ref={ref} className="played" style={{ "--card-w": `${cardWidth}px` } as CSSProperties}>
      {placeCards(sortHand(cards), width, cardWidth).map(({ card, offset }) => (
        <TableCard key={cardValue(card)} card={card} offset={offset} />
      ))}
    </div>
  );
}

/** What the server did when the player's time ran out; null cards mean a pass. */
export function autoText(t: Translate, cards: readonly Card[] | null, name?: string): string {
  const card = cards?.map(shortCard).join(" ");
  if (name === undefined) return card ? t("auto.played", { card }) : t("auto.passed");
  return card ? t("auto.otherPlayed", { name, card }) : t("auto.otherPassed", { name });
}

export function Opponents({
  view,
  clockFrom = null,
}: {
  view: StateView;
  clockFrom?: number | null;
}) {
  return (
    <ul className="opponents">
      {opponentsLeftToRight(view.players, view.seat).map((p) => (
        <Opponent key={p.seat} player={p} view={view} clockFrom={clockFrom} />
      ))}
    </ul>
  );
}

function Opponent({
  player,
  view,
  clockFrom,
}: {
  player: PlayerView;
  view: StateView;
  clockFrom: number | null;
}) {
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
      <span className="named-points">
        <span className="opponent-name">{player.name}</span>
        <MatchPoints view={view} seat={player.seat} />
      </span>
      <span className="opponent-count">
        {player.left ? (
          t("badge.left")
        ) : low ? (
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
      {view.turnSeconds !== null && (
        <span className="opponent-time">
          {turn && view.clock && clockFrom !== null && (
            <Clock clock={view.clock} from={view.pause ? null : clockFrom} />
          )}
        </span>
      )}
      <span className="badges">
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
        {player.bot && <BotBadge difficulty={player.difficulty} />}
      </span>
    </li>
  );
}
