import { cardValue, classify, isChop, type Card } from "@tien-len/rules";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CardMotion } from "../components/CardMotion";
import { TableCard } from "../components/Cards";
import { ErrorLine, Toast } from "../components/Common";
import { EarlierPlays } from "../components/EarlierPlays";
import { Hand } from "../components/Hand";
import { leaveCase, useLeaveDialog } from "../components/Leave";
import type { Invite } from "../components/InviteCard";
import { QuickRules } from "../components/QuickRules";
import { MySeat, Opponents } from "../components/Seat";
import { useStage } from "../components/Stage";
import { TableBar } from "../components/TableBar";
import { Clock, PauseTime, useTimeWarning } from "../components/TurnTime";
import { useWidth } from "../components/useWidth";
import {
  cardWidths,
  tableCardWidths,
  comboLabel,
  isLegalSelection,
  placeCards,
  playableValues,
  reconcileSelection,
  selectionHint,
  shortCard,
  sortHand,
  tableCombo,
  type Translate,
} from "../game/hand";
import type { Flow } from "../game/flow";
import { positionOf } from "../game/seats";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";
import type { StateView } from "../protocol";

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
  /** Not in practice games. */
  invite?: Invite;
  /** What just happened, for the cards that move. */
  flow?: Flow;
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
  invite,
  flow,
}: Props) {
  const { t } = useI18n();
  const { layout, connection, toast } = useStage();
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
  const me = view.players.find((p) => p.seat === view.seat);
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
  const showToast = toast !== null && !connection && !paused && !showError;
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
    <main
      className="screen game-screen"
      data-layout={layout}
      data-practice={practice ? true : undefined}
      // The game is over and the results come in a moment: nothing to use here, and nothing to say
      // that the results do not say.
      inert={view.phase === "finished"}
    >
      <TableBar
        onHome={leaving.open}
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

      <section
        className="felt"
        aria-label={t("app.name")}
        data-chop={view.table?.chop || undefined}
      >
        <EarlierPlays round={view.round} />
        {view.table ? (
          <>
            <div
              key={`${view.gameId}/${view.table.cards.map(cardValue).join()}`}
              className="table-play"
              data-from={positionOf(view.table.seat, view.seat, view.players.length)}
            >
              <PlayedCards cards={view.table.cards} fit />
            </div>
            {view.table.chop && <p className="chop">{t("table.chop")}</p>}
            <p className="sr-only">
              {table &&
                t("table.lastPlay", {
                  name: name(view.table.seat),
                  combo: comboLabel(t, table, view.table.chop),
                })}
            </p>
          </>
        ) : (
          <p className="table-empty">
            {myTurn
              ? view.requiredCard
                ? t("table.emptyLeadRequired", { card: shortCard(view.requiredCard) })
                : t("table.emptyLead")
              : t("table.emptyOther", { name: name(view.whoseTurn ?? view.seat) })}
          </p>
        )}
      </section>

      {me && <MySeat player={me} view={view} clockFrom={clockFrom} />}

      {/* One place of a fixed height for all of it, so that nothing moves and no card is covered. */}
      <div className="message">
        {/* These two are always there: screen readers only read changes of what they know. */}
        <div className={connection ? "note" : "sr-only"} data-warn>
          <p role="status">{connection?.text}</p>
        </div>
        <div className={paused && !connection ? "note" : "sr-only"}>
          {/* Whose turn it is shows in the rings; a pause has no other place. */}
          <p role="status">{statusText}</p>
          {pauseTime}
        </div>
        {showError && !connection && !paused && <ErrorLine code={error} />}
        {toast && (
          <div className={showToast ? "note" : "sr-only"}>
            <Toast>{toast}</Toast>
          </div>
        )}
        <p
          className="selection"
          aria-live="polite"
          hidden={connection !== null || paused !== null || showError || showToast}
        >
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
        fit
      />

      {/* Always there, so that the cards stay where they are. */}
      <div className="buttons">
        {connection?.onReconnect && (
          <button type="button" className="btn btn-primary big" onClick={connection.onReconnect}>
            {t("banner.reconnect")}
          </button>
        )}
        {myPause && !connection?.onReconnect && (
          <button type="button" className="btn btn-primary big" onClick={resume}>
            {t("pause.resume")}
          </button>
        )}
        {place === 0 && !myPause && !connection?.onReconnect && (
          <>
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
              // Whoever leads has to play.
              disabled={!myTurn || !view.table || iPassed || paused !== null}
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
          </>
        )}
      </div>
      {flow && <CardMotion view={view} flow={flow} />}
      {leaving.dialog}
      {rulesOpener && (
        <QuickRules
          returnTo={rulesOpener}
          onClose={() => setRulesOpener(null)}
          invite={invite}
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
  const cardWidth = fit ? tableCardWidths(width, height).played : cardWidths(width).table;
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
