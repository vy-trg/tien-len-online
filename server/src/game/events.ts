import {
  applyAction,
  classify,
  isChop,
  isGameOver,
  leaveGame,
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
       * Humans have a tokenHash; bots have `bot: true` and no token. On the Results screen it can
       * only be a new bot, with the next free seat number. In older logs it has the seat of a
       * player who left instead.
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
       * a `phase`, the room's phase at that moment, seat numbers stay until the next game and the
       * seat is only marked left. `host` names the new host when the host leaves; the server picks
       * it using connection state, which the log does not hold.
       */
      payload: { seat: number; phase?: "playing" | "finished"; host?: number };
    }
  | {
      type: "GameStarted";
      /**
       * requiredCard is null for every game after the first. `seats`, only there if someone has
       * left since the last game, lists the seats that play on: the first becomes seat 0, and so
       * on. `hands` and `leader` use the new numbers.
       */
      payload: { hands: Card[][]; leader: number; requiredCard: Card | null; seats?: number[] };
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
  /** Left during or after the game; gone from the room when the next one starts. */
  readonly left: boolean;
  /** Points over the finished games outside a match; a new bot starts at 0. */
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
  /** The plays of this round before the one on the table, oldest first. */
  readonly round: readonly (readonly Card[])[];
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

/** `seats`: the seat each player had before, by new seat. */
const newGame = (state: RoomState, game: GameState, seats: readonly number[]): RoomState => ({
  ...state,
  host: seats.indexOf(state.host),
  players: seats.map((old, seat) => ({ ...(state.players[old] as Player), seat })),
  phase: "playing",
  game,
  gameNumber: state.gameNumber + 1,
  stats: seats.map(() => ({ roundsWon: 0, chops: 0 })),
  tableIsChop: false,
  played: [],
  round: [],
  autoMoves: undefined,
  ...(state.match && { match: startMatchGame(state.match, seats) }),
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

/** The players who are in the next game, or already in this one, and did not leave. */
export const staying = (players: readonly Player[]): Player[] => players.filter((p) => !p.left);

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
      round: [],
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
      if (state.phase === "playing") fail(event, "a game is in progress");
      if (state.phase === "finished" && !bot) fail(event, "only a bot can join after a game");
      if (state.phase === "finished" && seat < state.players.length) {
        // Older logs only: just before the next game a bot took the seat of a player who left.
        if (!state.players[seat]?.left) fail(event, "that seat is taken");
        const players = state.players.map((p) =>
          p.seat === seat
            ? { seat, name, tokenHash: null, bot: true, difficulty, left: false, score: 0 }
            : p,
        );
        return { ...state, players, match: state.match && resetSeat(state.match, seat) };
      }
      if (seat !== state.players.length || staying(state.players).length >= MAX_PLAYERS) {
        fail(event, "bad seat");
      }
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
        const left = { ...state, players, host: next ?? state.host };
        if (state.phase === "finished" || !state.game) return left;
        const { table } = state.game;
        const game = leaveGame(state.game, seat);
        if (!table || (game.table && !isGameOver(game))) return { ...left, game };
        // That ended the round, which goes to whoever made the last play.
        const stats = state.stats.map((s, i) =>
          i === table.seat ? { ...s, roundsWon: s.roundsWon + 1 } : s,
        );
        const tableIsChop = game.table !== null && state.tableIsChop;
        return { ...left, game, stats, tableIsChop, round: [] };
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
      const seats = event.payload.seats ?? state.players.map((p) => p.seat);
      if (seats.some((s) => state.players[s]?.left !== false)) fail(event, "that player is gone");
      if (hands.length !== seats.length) fail(event, "hands do not match players");
      if (state.phase === "lobby") {
        if (!requiredCard) fail(event, "the first game needs a required card");
        const game: GameState = { ...startFirstGame(hands), whoseTurn: leader, requiredCard };
        return newGame(state, game, seats);
      }
      if (state.phase !== "finished" || !state.game) fail(event, "game already in progress");
      const game: GameState = { ...startLaterGame(hands, state.game.finished), whoseTurn: leader };
      return newGame(state, game, seats);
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
      const beaten = event.type === "Played" && before ? [before.cards] : [];
      const round = roundOver ? [] : [...state.round, ...beaten];
      const { [seat]: last, ...others } = state.autoMoves ?? {};
      const cards = event.type === "Played" ? event.payload.cards : null;
      const autoMoves = event.payload.auto
        ? { ...others, [seat]: { cards, count: (last?.count ?? 0) + 1 } }
        : last
          ? others
          : state.autoMoves;
      return { ...state, game: after, stats, tableIsChop, played, round, autoMoves };
    }
    case "GameFinished": {
      if (state.phase !== "playing" || !state.game || !isGameOver(state.game)) {
        fail(event, "game is not over");
      }
      const { finished } = state.game;
      if (state.match) {
        const gone = state.players.filter((p) => p.left).map((p) => p.seat);
        return { ...state, phase: "finished", match: finishMatchGame(state.match, finished, gone) };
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

/** A room, and the number of its current turn: the seq after the event that began it. */
export interface Progress {
  readonly state: RoomState | null;
  readonly turn: number;
}

/**
 * Applies events whose first has number `seq`. Someone leaving begins a new turn only if it was
 * theirs, so that nobody else gets more time or has their move refused.
 */
export const applyEvents = (from: Progress, events: readonly GameEvent[], seq: number) =>
  events.reduce(
    ({ state, turn }, event, i) => {
      const next = applyEvent(state, event);
      const began =
        event.type === "GameStarted" ||
        event.type === "Played" ||
        event.type === "Passed" ||
        (event.type === "PlayerLeft" && next.game?.whoseTurn !== state?.game?.whoseTurn);
      return { state: next, turn: began ? seq + i + 1 : turn };
    },
    from as { state: RoomState; turn: number },
  );

export function replayProgress(events: readonly GameEvent[]): { state: RoomState; turn: number } {
  if (events.length === 0) throw new Error("Cannot replay an empty event log");
  return applyEvents({ state: null, turn: 0 }, events, 0);
}

export const replay = (events: readonly GameEvent[]): RoomState => replayProgress(events).state;
