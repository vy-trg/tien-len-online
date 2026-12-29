import {
  applyAction,
  classify,
  isChop,
  isGameOver,
  startFirstGame,
  startLaterGame,
  type Card,
  type GameState,
} from "@tien-len/rules";
import {
  finishMatchGame,
  newMatch,
  resetSeat,
  startMatchGame,
  type Match,
  type MatchTarget,
} from "./match";

export type Difficulty = "easy" | "medium" | "hard";

/** Seconds a human has for one turn. */
export const TURN_SECONDS = [30, 45, 60] as const;
export type TurnSeconds = (typeof TURN_SECONDS)[number];
export const DEFAULT_TURN_SECONDS: TurnSeconds = 30;

export type GameEvent =
  /** Logs written before the turn timer existed have no turnSeconds: those rooms have no timer. */
  | { type: "GameCreated"; payload: { turnSeconds?: TurnSeconds } }
  /** The host's choice, between games only; null turns the timer off. */
  | { type: "TimerSet"; payload: { seconds: TurnSeconds | null } }
  /**
   * The host's choice, between games only; null means no limit, as in logs without this event.
   * Either value drops the points of a match that was on.
   */
  | { type: "MatchSet"; payload: { target: MatchTarget | null } }
  | {
      type: "PlayerJoined";
      /**
       * Humans have a tokenHash; bots have `bot: true` and no token. After the lobby it can only
       * be a new bot taking the seat of a player who left.
       */
      payload: {
        seat: number;
        name: string;
        tokenHash?: string;
        bot?: boolean;
        /** Bots only. Logs written before levels existed have none: those bots are "easy". */
        difficulty?: Difficulty;
      };
    }
  | {
      type: "PlayerLeft";
      /**
       * In the lobby (no `phase`) later seats shift down; see seatsAfterLeave. With
       * a `phase`, the room's phase at that moment, seat numbers stay and the seat is only marked
       * left. During a game a PlayerJoined with a bot follows if the seat still has cards. `host`
       * names the new host when the host leaves; the server picks it using connection state,
       * which the log does not hold.
       */
      payload: { seat: number; phase?: "playing" | "finished"; host?: number };
    }
  | {
      type: "GameStarted";
      /** requiredCard is null for every game after the first. */
      payload: { hands: Card[][]; leader: number; requiredCard: Card | null };
    }
  /** `auto`: the server moved because the player's time ran out. */
  | { type: "Played"; payload: { seat: number; cards: Card[]; auto?: true } }
  | { type: "Passed"; payload: { seat: number; auto?: true } }
  | { type: "GameFinished"; payload: { finishOrder: number[] } }
  /** The room is closed for good (idle, or no human left). Always the last event of a log. */
  | { type: "GameAbandoned"; payload: Record<string, never> };

export type EventType = GameEvent["type"];

export interface Player {
  readonly seat: number;
  readonly name: string;
  /** sha256 hex of the seat token (the raw token is never stored); null for bots. */
  readonly tokenHash: string | null;
  readonly bot: boolean;
  /** Null for humans. */
  readonly difficulty: Difficulty | null;
  /** Left on the Results screen or after their last card; the seat keeps its number until a bot takes it. */
  readonly left: boolean;
  /** Points over the finished games outside a match; a bot that takes a seat starts at 0. */
  readonly score: number;
}

export interface GameStats {
  /** Rounds in which this seat made the last play, including the round that ended the game. */
  readonly roundsWon: number;
  readonly chops: number;
}

/** What the server did for a seat whose time ran out. */
export interface AutoMove {
  /** Null for a pass. */
  readonly cards: readonly Card[] | null;
  /** How many it was for this seat in this game, to tell two equal ones apart. */
  readonly count: number;
}

export interface RoomState {
  readonly phase: "lobby" | "playing" | "finished";
  /** Seat that may start and restart. Seat 0 in the lobby; can move after a game. */
  readonly host: number;
  readonly players: readonly Player[];
  readonly game: GameState | null;
  /** Games started in this room so far. */
  readonly gameNumber: number;
  /** Per seat, for the current or just finished game. */
  readonly stats: readonly GameStats[];
  /** Whether the play on the table was a chop, so beating it is one too. */
  readonly tableIsChop: boolean;
  /** Every card played so far in the current game (public: everyone saw it). */
  readonly played: readonly Card[];
  /** Missing (an old log) and null both mean no timer. */
  readonly turnSeconds?: TurnSeconds | null;
  /** By seat, kept until that player moves again. */
  readonly autoMoves?: Readonly<Record<number, AutoMove>>;
  /** Missing when the room has no limit. */
  readonly match?: Match;
}

export const MAX_PLAYERS = 4;

/** Room scoreboard: points by finishing place, for each number of players. Every row adds up to 0. */
const POINTS: Record<number, readonly number[]> = {
  2: [3, -3],
  3: [3, 0, -3],
  4: [3, 1, -1, -3],
};

const newGame = (state: RoomState, game: GameState): RoomState => ({
  ...state,
  phase: "playing",
  game,
  gameNumber: state.gameNumber + 1,
  stats: state.players.map(() => ({ roundsWon: 0, chops: 0 })),
  tableIsChop: false,
  played: [],
  autoMoves: undefined,
  ...(state.match && { match: startMatchGame(state.match, state.players.length) }),
});

/**
 * Maps each remaining seat to its new seat when `leaving` goes: later seats shift down, so seats
 * stay 0..n-1 in join order. If the host (seat 0) leaves, the lowest remaining human moves to
 * seat 0 so the host is never a bot.
 */
export function seatsAfterLeave(players: readonly Player[], leaving: number): Map<number, number> {
  const remaining = players.filter((p) => p.seat !== leaving);
  if (leaving === 0) {
    const host = remaining.findIndex((p) => !p.bot);
    if (host > 0) remaining.unshift(...remaining.splice(host, 1));
  }
  return new Map(remaining.map((p, i) => [p.seat, i]));
}

/** Lowest-numbered human who is still in the room, other than `except`. */
function lowestHuman(players: readonly Player[], except: number): number | undefined {
  return players.find((p) => !p.bot && !p.left && p.seat !== except)?.seat;
}

function fail(event: GameEvent, why: string): never {
  throw new Error(`Cannot apply ${event.type}: ${why}`);
}

/** Pure; throws if the event does not fit the state (a corrupt log or a server bug). */
export function applyEvent(state: RoomState | null, event: GameEvent): RoomState {
  if (event.type === "GameCreated") {
    if (state) fail(event, "game already exists");
    return {
      phase: "lobby",
      host: 0,
      players: [],
      game: null,
      gameNumber: 0,
      stats: [],
      tableIsChop: false,
      played: [],
      turnSeconds: event.payload.turnSeconds,
    };
  }
  if (!state) fail(event, "no GameCreated before it");

  switch (event.type) {
    case "TimerSet": {
      if (state.phase === "playing") fail(event, "a game is in progress");
      return { ...state, turnSeconds: event.payload.seconds };
    }
    case "MatchSet": {
      if (state.phase === "playing") fail(event, "a game is in progress");
      const { target } = event.payload;
      return { ...state, match: target === null ? undefined : newMatch(target) };
    }
    case "PlayerJoined": {
      const { seat, name, tokenHash, bot = false } = event.payload;
      const difficulty = bot ? (event.payload.difficulty ?? "easy") : null;
      if (state.phase !== "lobby") {
        // A new bot takes the seat of a player who left: at once if it still has cards to play,
        // otherwise before the next game is dealt.
        if (!bot || !state.players[seat]?.left) fail(event, "only a bot can take a seat left");
        if (state.phase === "playing" && state.game?.finished.includes(seat)) {
          fail(event, "that seat has finished this game");
        }
        const players = state.players.map((p) =>
          p.seat === seat
            ? { seat, name, tokenHash: null, bot: true, difficulty, left: false, score: 0 }
            : p,
        );
        return { ...state, players, match: state.match && resetSeat(state.match, seat) };
      }
      if (seat !== state.players.length || seat >= MAX_PLAYERS) fail(event, "bad seat");
      if (!bot && tokenHash === undefined) fail(event, "a human needs a token");
      const player: Player = {
        seat,
        name,
        tokenHash: bot ? null : (tokenHash ?? null),
        bot,
        difficulty,
        left: false,
        score: 0,
      };
      return { ...state, players: [...state.players, player] };
    }
    case "PlayerLeft": {
      const { seat, phase, host } = event.payload;
      const leaver = state.players.find((p) => p.seat === seat);
      if (!leaver) fail(event, "no such seat");
      if (state.phase !== "lobby") {
        if (phase !== state.phase) fail(event, "the phase does not match the room");
        if (leaver.bot || leaver.left) fail(event, "that seat has no human to leave");
        const players = state.players.map((p) =>
          p.seat === seat ? { ...p, tokenHash: null, left: true } : p,
        );
        if (host !== undefined && seat !== state.host) fail(event, "only the host hands over");
        if (host !== undefined && lowestHuman(players, seat) === undefined) {
          fail(event, "no human to host");
        }
        const next = host ?? (seat === state.host ? lowestHuman(players, seat) : undefined);
        if (host !== undefined && players[host]?.bot !== false) fail(event, "host must be human");
        if (host !== undefined && players[host]?.left) fail(event, "host must still be here");
        return { ...state, players, host: next ?? state.host };
      }
      if (phase !== undefined) fail(event, "the phase does not match the room");
      const newSeat = seatsAfterLeave(state.players, seat);
      const players = state.players
        .filter((p) => newSeat.has(p.seat))
        .map((p) => ({ ...p, seat: newSeat.get(p.seat) as number }))
        .sort((a, b) => a.seat - b.seat);
      return { ...state, players };
    }
    case "GameStarted": {
      const { hands, leader, requiredCard } = event.payload;
      if (hands.length !== state.players.length) fail(event, "hands do not match players");
      if (state.phase === "lobby") {
        if (!requiredCard) fail(event, "the first game needs a required card");
        const game: GameState = { ...startFirstGame(hands), whoseTurn: leader, requiredCard };
        return newGame(state, game);
      }
      if (state.phase !== "finished" || !state.game) fail(event, "game already in progress");
      const game: GameState = { ...startLaterGame(hands, state.game.finished), whoseTurn: leader };
      return newGame(state, game);
    }
    case "Played":
    case "Passed": {
      if (state.phase !== "playing" || !state.game) fail(event, "game is not in progress");
      const action =
        event.type === "Played"
          ? ({ type: "play", seat: event.payload.seat, cards: event.payload.cards } as const)
          : ({ type: "pass", seat: event.payload.seat } as const);
      const result = applyAction(state.game, action);
      if (!result.ok) fail(event, result.reason);
      const before = state.game.table;
      const after = result.state;
      const { seat } = event.payload;
      let chop = false;
      if (event.type === "Played") {
        const combo = classify(event.payload.cards);
        chop = combo.type !== "invalid" && isChop(before?.combo ?? null, state.tableIsChop, combo);
      }
      const roundOver = after.table === null || isGameOver(after);
      const lastToPlay = event.type === "Played" ? seat : before?.seat;
      const stats = state.stats.map((s, i) => ({
        roundsWon: s.roundsWon + (roundOver && i === lastToPlay ? 1 : 0),
        chops: s.chops + (chop && i === seat ? 1 : 0),
      }));
      const tableIsChop =
        after.table !== null && (event.type === "Played" ? chop : state.tableIsChop);
      const played =
        event.type === "Played" ? [...state.played, ...event.payload.cards] : state.played;
      const { [seat]: last, ...others } = state.autoMoves ?? {};
      const cards = event.type === "Played" ? event.payload.cards : null;
      const autoMoves = event.payload.auto
        ? { ...others, [seat]: { cards, count: (last?.count ?? 0) + 1 } }
        : last
          ? others
          : state.autoMoves;
      return { ...state, game: after, stats, tableIsChop, played, autoMoves };
    }
    case "GameFinished": {
      if (state.phase !== "playing" || !state.game || !isGameOver(state.game)) {
        fail(event, "game is not over");
      }
      const { finished } = state.game;
      if (state.match) {
        return { ...state, phase: "finished", match: finishMatchGame(state.match, finished) };
      }
      const points = POINTS[state.players.length] ?? [];
      const players = state.players.map((p) => ({
        ...p,
        score: p.score + (points[finished.indexOf(p.seat)] ?? 0),
      }));
      return { ...state, phase: "finished", players };
    }
    case "GameAbandoned":
      return { ...state, phase: "finished" };
  }
}

/**
 * The seq after the event that began the current turn, given the seq of the first event; undefined
 * if none of them began one. Unlike the end of the log it stays the same when someone leaves.
 */
export function turnStart(events: readonly GameEvent[], firstSeq = 0): number | undefined {
  const began = events
    .map((e) => e.type === "GameStarted" || e.type === "Played" || e.type === "Passed")
    .lastIndexOf(true);
  return began < 0 ? undefined : firstSeq + began + 1;
}

export const replay = (events: readonly GameEvent[]): RoomState => {
  const state = events.reduce<RoomState | null>(applyEvent, null);
  if (!state) throw new Error("Cannot replay an empty event log");
  return state;
};
