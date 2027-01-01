import type { Card } from "@tien-len/rules";
import {
  replacedBots,
  staying,
  type AutoMove,
  type Difficulty,
  type GameStats,
  type RoomState,
  type TurnSeconds,
} from "./events";
import type { Match } from "./match";

export interface PlayerView {
  seat: number;
  name: string;
  /** Always 0 for a player who left: how many cards they had is nobody's business. */
  cardCount: number;
  bot: boolean;
  /** Null for humans. */
  difficulty: Difficulty | null;
  /** Left during or after the game; not part of the next one. */
  left: boolean;
  /** Points over the finished games outside a match. */
  score: number;
}

/** Someone who is dealt in from the next game, as everyone in the room sees them. */
export interface WaiterView {
  id: number;
  name: string;
  host: boolean;
  disconnected: boolean;
  /** They were in this room before and have their points back. */
  back: boolean;
  score: number;
  /** In the match that is on; 0 without one. */
  points: number;
  /** The seat of the bot that makes room for them; null for a free seat. */
  replaces: number | null;
}

/**
 * All that is sent to someone who waits: who is there and what comes next. It has no field for
 * cards, so no hand can end up in it.
 */
export interface WaitingView {
  phase: "playing" | "finished";
  /** The id of the viewer in `waiting`. */
  me: number;
  gameId: string;
  /** Who is in the next game too; not who left. Points are 0 without a match. */
  players: (Pick<PlayerView, "seat" | "name" | "bot" | "difficulty" | "score"> & {
    host: boolean;
    disconnected: boolean;
    points: number;
  })[];
  waiting: WaiterView[];
  turnSeconds: TurnSeconds | null;
  match: Match | null;
}

/** What the log does not hold. Durations, never clock times: phone clocks differ. */
export interface LiveView {
  /** Identifies the current turn; sent back with a play or pass. Null outside a game. */
  turn: number | null;
  /** The current turn's time; null for bots, without a timer and between games. */
  clock: { remainingMs: number; totalMs: number } | null;
  /** Who paused the game, and the time left until it resumes by itself. */
  pause: { seat: number; remainingMs: number } | null;
}

export interface StateView extends LiveView {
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
  /** The plays of this round before the one on the table, oldest first, without who made them. */
  round: Card[][];
  whoseTurn: number | null;
  passed: number[];
  /** Human seats with no live connection. */
  disconnected: number[];
  finishOrder: number[];
  /** Set only for the viewer who must lead with it. */
  requiredCard: Card | null;
  /** The viewer's own numbers for the current or just finished game; null in the lobby. */
  myStats: GameStats | null;
  /** Time per turn; null when the timer is off. */
  turnSeconds: TurnSeconds | null;
  /** What the server did when the viewer's time ran out, until the viewer moves again. */
  myAuto: AutoMove | null;
  /** The match to 10 points; null when the room has no limit. */
  match: Match | null;
  /** Who joined during or after the game, in the order they came. */
  waiting: WaiterView[];
}

function waitersOf(state: RoomState, connected: ReadonlySet<number>): WaiterView[] {
  const replaced = replacedBots(state);
  return state.waiting.map(({ id, name, cameWith, score, points }) => ({
    id,
    name,
    host: id === state.waitingHost,
    disconnected: !connected.has(id),
    back: cameWith !== undefined,
    score,
    points,
    replaces: replaced.get(id) ?? null,
  }));
}

export function waitingViewFor(
  state: RoomState,
  me: number,
  disconnected: readonly number[] = [],
  roomId = "",
  connectedWaiters: ReadonlySet<number> = new Set(),
): WaitingView {
  return {
    phase: state.phase === "playing" ? "playing" : "finished",
    me,
    gameId: `${roomId}:${state.gameNumber}`,
    players: staying(state.players).map(({ seat, name, bot, difficulty, score }) => ({
      seat,
      name,
      bot,
      difficulty,
      score,
      host: state.waitingHost === undefined && seat === state.host,
      disconnected: disconnected.includes(seat),
      points: state.match?.points?.[seat] ?? 0,
    })),
    waiting: waitersOf(state, connectedWaiters),
    turnSeconds: state.turnSeconds ?? null,
    match: state.match ?? null,
  };
}

export function viewFor(
  state: RoomState,
  seat: number,
  disconnected: readonly number[] = [],
  roomId = "",
  live: LiveView = { turn: null, clock: null, pause: null },
  connectedWaiters: ReadonlySet<number> = new Set(),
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
      cardCount: p.left ? 0 : (game?.hands[p.seat]?.length ?? 0),
      bot: p.bot,
      difficulty: p.difficulty,
      left: p.left,
      score: p.score,
    })),
    hand: [...(game?.hands[seat] ?? [])],
    table: game?.table
      ? { seat: game.table.seat, cards: [...game.table.cards], chop: state.tableIsChop }
      : null,
    round: state.round.map((cards) => [...cards]),
    whoseTurn: game && !over ? game.whoseTurn : null,
    passed: [...(game?.passed ?? [])],
    disconnected: [...disconnected],
    finishOrder: [...(game?.finished ?? [])],
    requiredCard: game && game.whoseTurn === seat ? game.requiredCard : null,
    myStats: state.stats[seat] ?? null,
    turnSeconds: state.turnSeconds ?? null,
    myAuto: state.autoMoves?.[seat] ?? null,
    match: state.match ?? null,
    waiting: waitersOf(state, connectedWaiters),
    ...live,
  };
}
