import {
  applyAction,
  isGameOver,
  startFirstGame,
  type Card,
  type GameState,
} from "@tien-len/rules";

export type GameEvent =
  | { type: "GameCreated"; payload: Record<string, never> }
  | { type: "PlayerJoined"; payload: { seat: number; name: string; tokenHash: string } }
  | {
      type: "GameStarted";
      payload: { hands: Card[][]; leader: number; requiredCard: Card };
    }
  | { type: "Played"; payload: { seat: number; cards: Card[] } }
  | { type: "Passed"; payload: { seat: number } }
  | { type: "GameFinished"; payload: { finishOrder: number[] } };

export type EventType = GameEvent["type"];

export interface Player {
  readonly seat: number;
  readonly name: string;
  /** sha256 hex of the seat token; the raw token is never stored. */
  readonly tokenHash: string;
}

export interface RoomState {
  readonly phase: "lobby" | "playing" | "finished";
  readonly players: readonly Player[];
  readonly game: GameState | null;
}

export const MAX_PLAYERS = 4;

function fail(event: GameEvent, why: string): never {
  throw new Error(`Cannot apply ${event.type}: ${why}`);
}

/** Pure; throws if the event does not fit the state (a corrupt log or a server bug). */
export function applyEvent(state: RoomState | null, event: GameEvent): RoomState {
  if (event.type === "GameCreated") {
    if (state) fail(event, "game already exists");
    return { phase: "lobby", players: [], game: null };
  }
  if (!state) fail(event, "no GameCreated before it");

  switch (event.type) {
    case "PlayerJoined": {
      const { seat, name, tokenHash } = event.payload;
      if (state.phase !== "lobby") fail(event, "game already started");
      if (seat !== state.players.length || seat >= MAX_PLAYERS) fail(event, "bad seat");
      return { ...state, players: [...state.players, { seat, name, tokenHash }] };
    }
    case "GameStarted": {
      const { hands, leader, requiredCard } = event.payload;
      if (state.phase !== "lobby") fail(event, "game already started");
      if (hands.length !== state.players.length) fail(event, "hands do not match players");
      const game: GameState = { ...startFirstGame(hands), whoseTurn: leader, requiredCard };
      return { ...state, phase: "playing", game };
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
      return { ...state, game: result.state };
    }
    case "GameFinished": {
      if (state.phase !== "playing" || !state.game || !isGameOver(state.game)) {
        fail(event, "game is not over");
      }
      return { ...state, phase: "finished" };
    }
  }
}

export const replay = (events: readonly GameEvent[]): RoomState => {
  const state = events.reduce<RoomState | null>(applyEvent, null);
  if (!state) throw new Error("Cannot replay an empty event log");
  return state;
};
