import type { Card, GameState, ValidCombo } from "@tien-len/rules";
import type { RoomState } from "../events";

/**
 * Everything a bot may know: its own hand plus what every player at the table can see.
 * Bots get only this, never the GameState, so they cannot look at other hands.
 */
export interface BotView {
  readonly seat: number;
  readonly seats: number;
  readonly hand: readonly Card[];
  readonly table: {
    readonly seat: number;
    readonly cards: readonly Card[];
    readonly combo: ValidCombo;
    /** The table play was a chop, so beating it is one too. */
    readonly chop: boolean;
  } | null;
  readonly passed: readonly number[];
  readonly finished: readonly number[];
  /** Indexed by seat. */
  readonly cardCounts: readonly number[];
  /** Every card played so far this game. */
  readonly played: readonly Card[];
  readonly requiredCard: Card | null;
}

export function botViewOf(
  game: GameState,
  seat: number,
  played: readonly Card[],
  tableIsChop: boolean,
): BotView {
  return {
    seat,
    seats: game.seats,
    hand: [...(game.hands[seat] ?? [])],
    table: game.table
      ? {
          seat: game.table.seat,
          cards: [...game.table.cards],
          combo: game.table.combo,
          chop: tableIsChop,
        }
      : null,
    passed: [...game.passed],
    finished: [...game.finished],
    cardCounts: game.hands.map((h) => h.length),
    played: [...played],
    // Like the players' view: only the seat that must lead with it is told.
    requiredCard: game.whoseTurn === seat ? game.requiredCard : null,
  };
}

export function toBotView(room: RoomState, seat: number): BotView {
  if (!room.game) throw new Error("No game in progress");
  return botViewOf(room.game, seat, room.played, room.tableIsChop);
}
