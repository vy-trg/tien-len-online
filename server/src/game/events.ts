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

/** A seat number, or someone who waits for the next game and has none yet. */
export type Place = number | { readonly waiting: number };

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
        /** Someone who left before is back: the hash of the token they had then. */
        restores?: string;
      };
    }
  | {
      type: "PlayerLeft";
      /**
       * In the lobby (no `phase`) later seats shift down; see seatsAfterLeave. With
       * a `phase`, the room's phase at that moment, seat numbers stay until the next game and the
       * seat is only marked left. `host` names the new host when the host leaves; the server picks
       * it using connection state, which the log does not hold. `waitingHost` is there instead when
       * only people who wait are left.
       */
      payload: {
        seat: number;
        phase?: "playing" | "finished";
        host?: number;
        waitingHost?: number;
      };
    }
  /** Someone joined during or after a game, and is dealt in from the next one. */
  | {
      type: "WaiterJoined";
      /** `restores` as for PlayerJoined. */
      payload: { id: number; name: string; tokenHash: string; restores?: string };
    }
  /** `host`: who of the others that wait becomes host, if this one was. */
  | { type: "WaiterLeft"; payload: { id: number; host?: number } }
  /** The host's choice, on the Results screen: this one gets the seat of that bot. */
  | { type: "BotPicked"; payload: { waiting: number; seat: number } }
  /** The token of someone who is back was used again: same person, same place, new token. */
  | { type: "TokenReplaced"; payload: { old: string; tokenHash: string } }
  | {
      type: "GameStarted";
      /**
       * requiredCard is null for every game after the first. `seats`, only there if someone has
       * left or joined since the last game, lists who plays on: the first becomes seat 0, and so
       * on. `hands` and `leader` use the new numbers.
       */
      payload: { hands: Card[][]; leader: number; requiredCard: Card | null; seats?: Place[] };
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
  /** Hash of the token that brought this player back to the room. */
  readonly cameWith?: string;
}

/** The points of someone who has no seat at the moment. */
interface Kept {
  readonly tokenHash: string;
  /** As in Player. */
  readonly score: number;
  /** Points in the match that is on; 0 without one. */
  readonly points: number;
  /** Their seat in the game that is on or just over; that game still gives them its points. */
  readonly seat: number | null;
}

export interface Waiter extends Kept {
  readonly id: number;
  readonly name: string;
  readonly cameWith?: string;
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
  /** Who is dealt in from the next game, in the order they came. Empty in the lobby. */
  readonly waiting: readonly Waiter[];
  /** Waiters so far, so that no id is used twice. */
  readonly waiterCount: number;
  /** The one who waits and is host, once everyone with a seat has left. `host` is unused then. */
  readonly waitingHost?: number;
  /** By waiter, the seat of the bot the host chose for them. */
  readonly picks: Readonly<Record<number, number>>;
  /** People who left. Their token brings their points back, once. */
  readonly former: readonly Kept[];
}

export const MAX_PLAYERS = 4;

/** Room scoreboard: points by finishing place, for each number of players. Every row adds up to 0. */
const POINTS: Record<number, readonly number[]> = {
  2: [3, -3],
  3: [3, 0, -3],
  4: [3, 1, -1, -3],
};

function newGame(state: RoomState, game: GameState, places: readonly Place[]): RoomState {
  const { waitingHost, ...rest } = state;
  const before = places.map((place) => {
    if (typeof place !== "number") return state.waiting.find((w) => w.id === place.waiting)!;
    return { ...state.players[place]!, points: state.match?.points?.[place] ?? 0 };
  });
  const players = before.map((b, seat): Player => {
    const { name, tokenHash, score, cameWith } = b;
    const { bot, difficulty } = "bot" in b ? b : { bot: false, difficulty: null };
    const player = { seat, name, tokenHash, bot, difficulty, left: false, score };
    return cameWith === undefined ? player : { ...player, cameWith };
  });
  const isHost = (place: Place) =>
    typeof place === "number"
      ? waitingHost === undefined && place === state.host
      : place.waiting === waitingHost;
  /** The game they left is history, and so is a match that was won. */
  const matchOver = typeof state.match?.winner === "number";
  const onward = <T extends Kept>(p: T): T => ({
    ...p,
    seat: null,
    points: matchOver ? 0 : p.points,
  });
  return {
    ...rest,
    host: places.findIndex(isHost),
    players,
    phase: "playing",
    game,
    gameNumber: state.gameNumber + 1,
    stats: places.map(() => ({ roundsWon: 0, chops: 0 })),
    tableIsChop: false,
    played: [],
    round: [],
    autoMoves: undefined,
    ...(state.match && {
      match: startMatchGame(
        state.match,
        before.map((b) => b.points),
      ),
    }),
    waiting: state.waiting
      .filter(({ id }) => !places.some((p) => typeof p !== "number" && p.waiting === id))
      .map(onward),
    picks: {},
    former: state.former.map(onward),
  };
}

const withoutPoints = <T extends Kept>(people: readonly T[]): T[] =>
  people.map((p) => ({ ...p, points: 0 }));

/** The game is over: gives everyone who left it, also those already back, what it gave them. */
function settle(state: RoomState): RoomState {
  const settled = <T extends Kept>(p: T): T =>
    p.seat === null
      ? p
      : {
          ...p,
          score: state.players[p.seat]?.score ?? 0,
          points: state.match?.points?.[p.seat] ?? 0,
        };
  return { ...state, waiting: state.waiting.map(settled), former: state.former.map(settled) };
}

/** Takes the points of whoever left with this token. After that the token is worth nothing. */
function takeBack(state: RoomState, event: GameEvent, restores: string | undefined) {
  if (restores === undefined) return { former: state.former, kept: null };
  const kept = state.former.find((f) => f.tokenHash === restores);
  if (!kept) fail(event, "nobody left with that token");
  return { former: state.former.filter((f) => f !== kept), kept };
}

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

/** Humans who are in the room, with a seat or waiting for one. Bots never make a room full. */
export const humansIn = ({ players, waiting }: RoomState): number =>
  staying(players).filter((p) => !p.bot).length + waiting.length;

/** Everyone who wants to play the next game, bots included; can be more than there are seats. */
export const wantToPlay = ({ players, waiting }: RoomState): number =>
  staying(players).length + waiting.length;

/**
 * By waiter: the seat of the bot that makes room for them in the next game, or null for a free
 * seat. Free seats go first. Then comes the host's choice, or else the bot that was added last.
 */
export function replacedBots(state: RoomState): Map<number, number | null> {
  const { waiting, picks } = state;
  const free = MAX_PLAYERS - staying(state.players).length;
  const replacing = waiting.slice(free);
  const picked = new Set(replacing.map((w) => picks[w.id]));
  const others = state.players.filter((p) => p.bot && !p.left && !picked.has(p.seat));
  return new Map(
    waiting.map((w, i) => [w.id, i < free ? null : (picks[w.id] ?? others.pop()?.seat ?? null)]),
  );
}

/** Who plays the next game, by new seat: the seats of now, with bots replaced, then new ones. */
export function nextPlaces(state: RoomState): Place[] {
  const replaced = replacedBots(state);
  const inSeat = new Map([...replaced].map(([id, seat]) => [seat, id]));
  const added = [...replaced].filter(([, seat]) => seat === null);
  return [
    ...staying(state.players).map(({ seat }) => {
      const id = inSeat.get(seat);
      return id === undefined ? seat : { waiting: id };
    }),
    ...added.map(([id]) => ({ waiting: id })),
  ];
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
      round: [],
      turnSeconds: event.payload.turnSeconds,
      waiting: [],
      waiterCount: 0,
      picks: {},
      former: [],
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
      return {
        ...state,
        match: target === null ? undefined : newMatch(target),
        waiting: withoutPoints(state.waiting),
        former: withoutPoints(state.former),
      };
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
      const { restores } = event.payload;
      const { former, kept } = takeBack(state, event, restores);
      const player: Player = {
        seat,
        name,
        tokenHash: bot ? null : (tokenHash ?? null),
        bot,
        difficulty,
        left: false,
        score: kept?.score ?? 0,
        ...(restores !== undefined && { cameWith: restores }),
      };
      return { ...state, former, players: [...state.players, player] };
    }
    case "PlayerLeft": {
      const { seat, phase, host } = event.payload;
      const leaver = state.players.find((p) => p.seat === seat);
      if (!leaver) fail(event, "no such seat");
      const { tokenHash, score } = leaver;
      const points = state.match?.points?.[seat] ?? 0;
      const former =
        tokenHash === null
          ? state.former
          : [
              ...state.former,
              { tokenHash, score, points, seat: state.phase === "lobby" ? null : seat },
            ];
      if (state.phase !== "lobby") {
        if (phase !== state.phase) fail(event, "the phase does not match the room");
        if (leaver.bot || leaver.left) fail(event, "that seat has no human to leave");
        const players = state.players.map((p) =>
          p.seat === seat ? { ...p, tokenHash: null, cameWith: undefined, left: true } : p,
        );
        if (host !== undefined && seat !== state.host) fail(event, "only the host hands over");
        if (host !== undefined && lowestHuman(players, seat) === undefined) {
          fail(event, "no human to host");
        }
        const { waitingHost } = event.payload;
        if (waitingHost !== undefined && !state.waiting.some((w) => w.id === waitingHost)) {
          fail(event, "that host does not wait");
        }
        if (waitingHost !== undefined && lowestHuman(players, seat) !== undefined) {
          fail(event, "someone with a seat can be host");
        }
        const next = host ?? (seat === state.host ? lowestHuman(players, seat) : undefined);
        if (host !== undefined && players[host]?.bot !== false) fail(event, "host must be human");
        if (host !== undefined && players[host]?.left) fail(event, "host must still be here");
        const left = {
          ...state,
          players,
          former,
          host: next ?? state.host,
          ...(waitingHost !== undefined && { waitingHost }),
        };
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
      return { ...state, players, former };
    }
    case "WaiterJoined": {
      const { id, name, tokenHash, restores } = event.payload;
      if (state.phase === "lobby") fail(event, "no game to wait for");
      if (id !== state.waiterCount) fail(event, "bad id");
      if (humansIn(state) >= MAX_PLAYERS) fail(event, "the room is full");
      const { former, kept } = takeBack(state, event, restores);
      const { score, points, seat } = kept ?? { score: 0, points: 0, seat: null };
      const waiter: Waiter = {
        id,
        name,
        tokenHash,
        score,
        points,
        seat,
        ...(restores !== undefined && { cameWith: restores }),
      };
      return { ...state, former, waiting: [...state.waiting, waiter], waiterCount: id + 1 };
    }
    case "WaiterLeft": {
      const { id, host } = event.payload;
      const leaver = state.waiting.find((w) => w.id === id);
      if (!leaver) fail(event, "nobody waits with that id");
      const waiting = state.waiting.filter((w) => w !== leaver);
      if (host !== undefined && state.waitingHost !== id) fail(event, "only the host hands over");
      if (host !== undefined && !waiting.some((w) => w.id === host)) fail(event, "bad host");
      const { tokenHash, score, points, seat } = leaver;
      return {
        ...state,
        waiting,
        former: [...state.former, { tokenHash, score, points, seat }],
        ...(host !== undefined && { waitingHost: host }),
      };
    }
    case "BotPicked": {
      const { waiting: id, seat } = event.payload;
      if (state.phase !== "finished") fail(event, "the game is not over");
      if (typeof replacedBots(state).get(id) !== "number") fail(event, "needs no bot's seat");
      const bot = state.players[seat];
      if (!bot?.bot || bot.left) fail(event, "that is not a bot");
      const others = Object.entries(state.picks).filter(([, taken]) => taken !== seat);
      return { ...state, picks: { ...Object.fromEntries(others), [id]: seat } };
    }
    case "TokenReplaced": {
      const { old, tokenHash } = event.payload;
      const renew = <T extends Player | Waiter>(p: T): T =>
        p.cameWith === old ? { ...p, tokenHash } : p;
      if (![...state.players, ...state.waiting].some((p) => p.cameWith === old)) {
        fail(event, "nobody came back with that token");
      }
      return {
        ...state,
        players: state.players.map(renew),
        waiting: state.waiting.map(renew),
      };
    }
    case "GameStarted": {
      const { hands, leader, requiredCard } = event.payload;
      const seats = event.payload.seats ?? state.players.map((p) => p.seat);
      const here = (place: Place) =>
        typeof place === "number"
          ? state.players[place]?.left === false
          : state.waiting.some((w) => w.id === place.waiting);
      if (!seats.every(here)) fail(event, "that player is gone");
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
        const match = finishMatchGame(state.match, finished, gone);
        return settle({ ...state, phase: "finished", match });
      }
      const points = POINTS[state.players.length] ?? [];
      const players = state.players.map((p) => ({
        ...p,
        score: p.score + (points[finished.indexOf(p.seat)] ?? 0),
      }));
      return settle({ ...state, phase: "finished", players });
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
