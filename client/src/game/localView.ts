import { applyAction, isChop, isGameOver, type Card, type GameState } from "@tien-len/rules";
import type { StateView } from "../protocol";

/** Where the person sits in the tutorial and in practice games. */
export const MY_SEAT = 0;

/** A game that runs in the browser, without a server. */
export interface LocalGame {
  /** Tells one practice game from another; the tutorial does not need it. */
  readonly id?: string;
  readonly game: GameState;
  /** The play on the table was a chop, so beating it is one too. */
  readonly tableIsChop: boolean;
  /** The plays of this round before the one on the table, oldest first. */
  readonly round: readonly (readonly Card[])[];
}

export type LocalAction = { type: "play"; cards: readonly Card[] } | { type: "pass" };

/** The action by whoever's turn it is; null if the rules reject it. */
export function advanceLocal(local: LocalGame, action: LocalAction): LocalGame | null {
  const { id, game, tableIsChop, round } = local;
  const result = applyAction(game, { ...action, seat: game.whoseTurn });
  if (!result.ok) return null;
  const { table } = result.state;
  if (action.type === "pass" || !table) {
    return {
      id,
      game: result.state,
      tableIsChop: table !== null && tableIsChop,
      round: table ? round : [],
    };
  }
  return {
    id,
    game: result.state,
    tableIsChop: isChop(game.table?.combo ?? null, tableIsChop, table.combo),
    round: game.table ? [...round, game.table.cards] : [],
  };
}

/** What the table components need, as the server would send it to MY_SEAT. */
export function localView({ id, game, tableIsChop, round }: LocalGame, myName: string): StateView {
  const over = isGameOver(game);
  return {
    phase: over ? "finished" : "playing",
    gameId: id ?? "local",
    seat: MY_SEAT,
    host: MY_SEAT,
    players: game.hands.map((hand, seat) => ({
      seat,
      name: seat === MY_SEAT ? myName : `Bot ${seat}`,
      cardCount: hand.length,
      bot: seat !== MY_SEAT,
      difficulty: seat === MY_SEAT ? null : "easy",
      left: false,
      score: 0,
    })),
    hand: [...(game.hands[MY_SEAT] ?? [])],
    table: game.table && {
      seat: game.table.seat,
      cards: [...game.table.cards],
      chop: tableIsChop,
    },
    round: round.map((cards) => [...cards]),
    whoseTurn: over ? null : game.whoseTurn,
    passed: [...game.passed],
    disconnected: [],
    finishOrder: [...game.finished],
    requiredCard: game.whoseTurn === MY_SEAT ? game.requiredCard : null,
    myStats: null,
    turnSeconds: null,
    clock: null,
    pause: null,
    myAuto: null,
    waiting: [],
    match: null,
    turn: null,
  };
}
