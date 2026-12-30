import { useI18n } from "../i18nContext";
import { opponentsLeftToRight } from "../game/hand";
import { positionOf } from "../game/seats";
import type { PlayerView, StateView } from "../protocol";
import { CardBack } from "./Cards";
import { MatchPoints } from "./MatchPoints";
import { RingClock, TurnRing } from "./TurnTime";

interface SeatProps {
  player: PlayerView;
  view: StateView;
  /** When `view` arrived, or null while it may be out of date; then no countdown is shown. */
  clockFrom?: number | null;
}

/** The circle with the initial, or the time left while it is this player's turn. */
function Avatar({ player, view, clockFrom = null }: SeatProps) {
  const turn = view.whoseTurn === player.seat;
  return (
    <span
      className="avatar"
      data-low={player.cardCount === 1 || undefined}
      data-turn={turn || undefined}
    >
      {turn && view.clock && clockFrom !== null ? (
        <RingClock clock={view.clock} from={view.pause ? null : clockFrom} />
      ) : (
        <>
          {turn && <TurnRing part={1} />}
          <span aria-hidden="true">{[...player.name.trim()][0]?.toUpperCase()}</span>
        </>
      )}
    </span>
  );
}

function NameAndPoints({ player, view }: SeatProps) {
  return (
    <span className="named-points">
      <span className="player-name">{player.name}</span>
      <MatchPoints view={view} seat={player.seat} />
    </span>
  );
}

export function MySeat(props: SeatProps) {
  return (
    <div className="player me">
      <Avatar {...props} />
      <NameAndPoints {...props} />
    </div>
  );
}

export function Opponents({ view, clockFrom }: { view: StateView; clockFrom?: number | null }) {
  return (
    // Safari drops the list role of a list without bullets.
    <ul className="opponents" role="list">
      {opponentsLeftToRight(view.players, view.seat).map((p) => (
        <Opponent key={p.seat} player={p} view={view} clockFrom={clockFrom} />
      ))}
    </ul>
  );
}

function Opponent({ player, view, clockFrom }: SeatProps) {
  const { t } = useI18n();
  const { seat, cardCount, left, bot, difficulty } = player;
  const low = cardCount === 1;
  const level = bot && t("badge.botLevel", { level: t(`bot.${difficulty ?? "easy"}`) });
  /** Every status this player can get during a game. */
  const possible = [
    t("badge.disconnected"),
    t("badge.finished"),
    t("table.oneCardLeft"),
    t("badge.passed"),
    ...(level ? [level] : []),
  ];
  // The most important first: only that one is visible, there is no room for more.
  const statuses = left
    ? [t("badge.left")]
    : [
        view.disconnected.includes(seat) && t("badge.disconnected"),
        view.finishOrder.includes(seat) && t("badge.finished"),
        low && t("table.oneCardLeft"),
        view.passed.includes(seat) && t("badge.passed"),
        level,
      ].filter((status) => status !== false);
  const [status, ...others] = statuses;
  if (cardCount > 1) others.unshift(t("table.cardsMany", { count: cardCount }));
  return (
    <li
      className="player opponent"
      aria-current={view.whoseTurn === seat ? "true" : undefined}
      data-at={positionOf(seat, view.seat, view.players.length)}
      data-low={low || undefined}
      data-left={left || undefined}
    >
      <Avatar player={player} view={view} clockFrom={clockFrom} />
      <NameAndPoints player={player} view={view} />
      <span className="fan">
        {Array.from({ length: cardCount }, (_, i) => (
          <CardBack key={i} />
        ))}
      </span>
      <span className="player-status" data-level={(level && status === level) || undefined}>
        {low && status === t("table.oneCardLeft") && (
          <svg className="low-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2 1 22h22ZM11 9h2v6h-2Zm0 8h2v2h-2Z" />
          </svg>
        )}
        {status}
      </span>
      {/* Takes the width of the longest status, for the cards next to it at the top. */}
      <span className="status-room" aria-hidden="true">
        {possible.map((text) => (
          <span
            key={text}
            data-text={text}
            data-icon={text === t("table.oneCardLeft")}
            data-level={text === level || undefined}
          />
        ))}
      </span>
      {others.length > 0 && <span className="sr-only">{others.join(", ")}</span>}
    </li>
  );
}
