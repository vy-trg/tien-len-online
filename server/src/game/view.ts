import type { Card } from "@tien-len/rules";
import type { Difficulty, GameStats, RoomState } from "./events";

export interface PlayerView {
  seat: number;
  name: string;
  cardCount: number;
  bot: boolean;
  /** Null for humans. */
  difficulty: Difficulty | null;
  /** Left on the Results screen; a bot takes the seat when the next game starts. */
  left: boolean;
  /** Points over every finished game in this room. */
  score: number;
}

export interface StateView {
  phase: RoomState["phase"];
  /** Identifies one game: changes when the room plays again. */
  gameId: string;
  seat: number;
  /** Seat that may start and restart. */
  host: number;
  players: PlayerView[];
  /** Only the viewer's own cards. */
  hand: Card[];
  table: { seat: number; cards: Card[]; chop: boolean } | null;
  whoseTurn: number | null;
  passed: number[];
  /** Human seats with no live connection. */
  disconnected: number[];
  finishOrder: number[];
  /** Set only for the viewer who must lead with it. */
  requiredCard: Card | null;
  /** The viewer's own numbers for the current or just finished game; null in the lobby. */
  myStats: GameStats | null;
}

export function viewFor(
  state: RoomState,
  seat: number,
  disconnected: readonly number[] = [],
  roomId = "",
): StateView {
  const game = state.game;
  const over = game !== null && game.finished.length >= game.seats;
  return {
    phase: state.phase,
    gameId: `${roomId}:${state.gameNumber}`,
    seat,
    host: state.host,
    players: state.players.map((p) => ({
      seat: p.seat,
      name: p.name,
      cardCount: game?.hands[p.seat]?.length ?? 0,
      bot: p.bot,
      difficulty: p.difficulty,
      left: p.left,
      score: p.score,
    })),
    hand: [...(game?.hands[seat] ?? [])],
    table: game?.table
      ? { seat: game.table.seat, cards: [...game.table.cards], chop: state.tableIsChop }
      : null,
    whoseTurn: game && !over ? game.whoseTurn : null,
    passed: [...(game?.passed ?? [])],
    disconnected: [...disconnected],
    finishOrder: [...(game?.finished ?? [])],
    requiredCard: game && game.whoseTurn === seat ? game.requiredCard : null,
    myStats: state.stats[seat] ?? null,
  };
}
