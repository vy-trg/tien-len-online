import type { Card } from "@tien-len/rules";
import type { RoomState } from "./events";

export interface PlayerView {
  seat: number;
  name: string;
  cardCount: number;
  bot: boolean;
  /** Left on the Results screen; a bot takes the seat when the next game starts. */
  left: boolean;
}

export interface StateView {
  phase: RoomState["phase"];
  seat: number;
  /** Seat that may start and restart. */
  host: number;
  players: PlayerView[];
  /** Only the viewer's own cards. */
  hand: Card[];
  table: { seat: number; cards: Card[] } | null;
  whoseTurn: number | null;
  passed: number[];
  /** Human seats with no live connection. */
  disconnected: number[];
  finishOrder: number[];
  /** Set only for the viewer who must lead with it. */
  requiredCard: Card | null;
}

export function viewFor(
  state: RoomState,
  seat: number,
  disconnected: readonly number[] = [],
): StateView {
  const game = state.game;
  const over = game !== null && game.finished.length >= game.seats;
  return {
    phase: state.phase,
    seat,
    host: state.host,
    players: state.players.map((p) => ({
      seat: p.seat,
      name: p.name,
      cardCount: game?.hands[p.seat]?.length ?? 0,
      bot: p.bot,
      left: p.left,
    })),
    hand: [...(game?.hands[seat] ?? [])],
    table: game?.table ? { seat: game.table.seat, cards: [...game.table.cards] } : null,
    whoseTurn: game && !over ? game.whoseTurn : null,
    passed: [...(game?.passed ?? [])],
    disconnected: [...disconnected],
    finishOrder: [...(game?.finished ?? [])],
    requiredCard: game && game.whoseTurn === seat ? game.requiredCard : null,
  };
}
