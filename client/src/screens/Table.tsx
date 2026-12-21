import { cardValue, type Card } from "@tien-len/rules";
import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { CardBack, HandCard, TableCard } from "../components/Cards";
import { Badge, ErrorLine, LanguageToggle } from "../components/Common";
import {
  comboLabel,
  describeSelection,
  opponentsLeftToRight,
  playableValues,
  reconcileSelection,
  sortHand,
  splitRows,
  tableCombo,
} from "../game/hand";
import { cardLabel, type MessageKey } from "../i18n";
import { useI18n } from "../i18nContext";
import type { PlayerView, StateView } from "../protocol";

const NARROW = "(max-width: 479px)";

function subscribeNarrow(onChange: () => void) {
  if (typeof matchMedia !== "function") return () => undefined;
  const query = matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const isNarrow = () => typeof matchMedia === "function" && matchMedia(NARROW).matches;

interface Props {
  view: StateView;
  error: string | null;
  play(cards: Card[]): Promise<boolean>;
  pass(): void;
}

export function Table({ view, error, play, pass }: Props) {
  const { t, lang } = useI18n();
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const hand = sortHand(view.hand);
  const chosen = reconcileSelection(selected, hand);
  const playable = playableValues(view);
  const myTurn = view.whoseTurn === view.seat;
  const iPassed = view.passed.includes(view.seat);
  const table = tableCombo(view);
  const selectedCards = hand.filter((c) => chosen.has(cardValue(c)));
  const summary = describeSelection(selectedCards, table);
  const rows = splitRows(hand, narrow);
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
      <div className="top-bar top-bar-end">
        <LanguageToggle />
      </div>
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
            <ul className="played">
              {view.table.cards.map((c) => (
                <li key={cardValue(c)}>
                  <TableCard card={c} />
                </li>
              ))}
            </ul>
            <p className="played-by">
              {table &&
                t("table.lastPlay", {
                  name: name(view.table.seat),
                  combo: comboLabel(t, table, false),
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
        {view.requiredCard && (
          <p className="required-hint">
            {t("table.hintRequired", { card: cardLabel(lang, view.requiredCard) })}
          </p>
        )}
        <p className="selection" aria-live="polite">
          {summary.kind === "none" && t("table.selectedNone")}
          {summary.kind === "invalid" && t("table.selectedInvalid")}
          {summary.kind === "valid" &&
            t("table.selected", { combo: comboLabel(t, summary.combo, summary.chop) })}
          {iPassed && ` · ${t("badge.passed")}`}
        </p>

        <div className="hand" role="group" aria-label={t("table.yourHand")}>
          {rows.map((row, i) => (
            <div key={i} className="hand-row" style={{ "--k": row.length } as CSSProperties}>
              {row.map((card) => (
                <HandCard
                  key={cardValue(card)}
                  card={card}
                  selected={chosen.has(cardValue(card))}
                  dimmed={playable !== null && !playable.has(cardValue(card))}
                  required={
                    view.requiredCard !== null && cardValue(view.requiredCard) === cardValue(card)
                  }
                  onToggle={() => toggle(card)}
                />
              ))}
            </div>
          ))}
        </div>

        <div className="buttons">
          <button type="button" className="btn big" disabled={!myTurn || iPassed} onClick={pass}>
            {t("action.pass")}
          </button>
          <button
            type="button"
            className="btn btn-primary big"
            disabled={!myTurn || iPassed || selectedCards.length === 0}
            onClick={submitPlay}
          >
            {t("action.play")}
          </button>
        </div>
        <ErrorLine code={error} />
      </section>
    </main>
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
        {turn && <Badge tone="accent">{t("badge.playing")}</Badge>}
        {player.bot && <Badge>{t("badge.bot")}</Badge>}
        {view.passed.includes(player.seat) && <Badge>{t("badge.passed")}</Badge>}
        {view.disconnected.includes(player.seat) && (
          <Badge tone="warn">{t("badge.disconnected")}</Badge>
        )}
        {out && <Badge>{t("badge.finished")}</Badge>}
      </span>
    </li>
  );
}
