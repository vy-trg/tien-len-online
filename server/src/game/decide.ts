import {
  applyAction,
  cardValue,
  fullDeck,
  isGameOver,
  laterGameLeader,
  leaveGame,
  startFirstGame,
  type Card,
} from "@tien-len/rules";
import type { ErrorCode } from "../errors";
import { deal } from "./deal";
import {
  MAX_PLAYERS,
  staying,
  type Difficulty,
  type GameEvent,
  type RoomState,
  type TurnSeconds,
} from "./events";
import type { MatchTarget } from "./match";
import { cryptoRandomInt, shuffle, type RandomInt } from "./shuffle";

export type Decision = { ok: true; events: GameEvent[] } | { ok: false; code: ErrorCode };

const no = (code: ErrorCode): Decision => ({ ok: false, code });

export function decideJoin(state: RoomState, name: string, tokenHash: string): Decision {
  if (state.phase !== "lobby") return no("GAME_ALREADY_STARTED");
  if (state.players.length >= MAX_PLAYERS) return no("ROOM_FULL");
  const seat = state.players.length;
  return { ok: true, events: [{ type: "PlayerJoined", payload: { seat, name, tokenHash } }] };
}

export function decideAddBot(state: RoomState, seat: number, difficulty: Difficulty): Decision {
  if (seat !== state.host) return no("NOT_HOST");
  if (state.phase === "playing") return no("GAME_ALREADY_STARTED");
  if (staying(state.players).length >= MAX_PLAYERS) return no("ROOM_FULL");
  const bots = state.players.filter((p) => p.bot).length;
  return {
    ok: true,
    events: [
      {
        type: "PlayerJoined",
        payload: { seat: state.players.length, name: `Bot ${bots + 1}`, bot: true, difficulty },
      },
    ],
  };
}

export function decideSetTimer(
  state: RoomState,
  seat: number,
  seconds: TurnSeconds | null,
): Decision {
  if (seat !== state.host) return no("NOT_HOST");
  if (state.phase === "playing") return no("GAME_ALREADY_STARTED");
  if (seconds === (state.turnSeconds ?? null)) return { ok: true, events: [] };
  return { ok: true, events: [{ type: "TimerSet", payload: { seconds } }] };
}

export function decideSetMatch(
  state: RoomState,
  seat: number,
  target: MatchTarget | null,
): Decision {
  if (seat !== state.host) return no("NOT_HOST");
  if (state.phase === "playing") return no("GAME_ALREADY_STARTED");
  if (target === (state.match?.target ?? null)) return { ok: true, events: [] };
  return { ok: true, events: [{ type: "MatchSet", payload: { target } }] };
}

/**
 * In the lobby the seat is freed and later seats shift down. After that the seat is only marked
 * left; if it was the host's, the lowest-numbered connected human takes over (or, if nobody is
 * connected, the lowest-numbered human still in the room). During a game this can end it.
 */
export function decideLeave(
  state: RoomState,
  seat: number,
  connected: ReadonlySet<number> = new Set(),
): Decision {
  const { phase } = state;
  if (phase === "lobby") {
    return { ok: true, events: [{ type: "PlayerLeft", payload: { seat } }] };
  }
  const others = state.players.filter((p) => !p.bot && !p.left && p.seat !== seat);
  const host =
    seat === state.host
      ? (others.find((p) => connected.has(p.seat)) ?? others[0])?.seat
      : undefined;
  const payload = host === undefined ? { seat, phase } : { seat, phase, host };
  const events: GameEvent[] = [{ type: "PlayerLeft", payload }];
  const after = phase === "playing" && state.game && leaveGame(state.game, seat);
  if (after && isGameOver(after)) {
    events.push({ type: "GameFinished", payload: { finishOrder: [...after.finished] } });
  }
  return { ok: true, events };
}

export function decideStart(
  state: RoomState,
  seat: number,
  rand: RandomInt = cryptoRandomInt,
): Decision {
  if (seat !== state.host) return no("NOT_HOST");
  if (state.phase !== "lobby") return no("GAME_ALREADY_STARTED");
  if (state.players.length < 2) return no("NOT_ENOUGH_PLAYERS");
  const { hands } = deal(shuffle(fullDeck(), rand), state.players.length);
  const { whoseTurn, requiredCard } = startFirstGame(hands);
  if (!requiredCard) throw new Error("First game has no required card");
  return {
    ok: true,
    events: [{ type: "GameStarted", payload: { hands, leader: whoseTurn, requiredCard } }],
  };
}

/**
 * "Play again" for everyone who is still in the room: the best of them in the last game leads, and
 * there is no required card. A bot added since then has no place, so it never leads.
 */
export function decideRestart(
  state: RoomState,
  seat: number,
  rand: RandomInt = cryptoRandomInt,
): Decision {
  if (seat !== state.host) return no("NOT_HOST");
  if (state.phase !== "finished" || !state.game) return no("GAME_NOT_FINISHED");
  const seats = staying(state.players).map((p) => p.seat);
  if (seats.length < 2) return no("NOT_ENOUGH_PLAYERS");
  const { hands } = deal(shuffle(fullDeck(), rand), seats.length);
  const best = laterGameLeader(state.game.finished.filter((s) => seats.includes(s)));
  const payload = { hands, leader: seats.indexOf(best), requiredCard: null };
  const someoneLeft = seats.length < state.players.length;
  return {
    ok: true,
    events: [{ type: "GameStarted", payload: someoneLeft ? { ...payload, seats } : payload }],
  };
}

function decideAction(
  state: RoomState,
  action: { type: "play"; seat: number; cards: Card[] } | { type: "pass"; seat: number },
  auto?: { auto: true },
): Decision {
  if (state.phase !== "playing" || !state.game) return no("GAME_NOT_PLAYING");
  const result = applyAction(state.game, action);
  if (!result.ok) return no(result.reason);
  const events: GameEvent[] = [
    action.type === "play"
      ? { type: "Played", payload: { seat: action.seat, cards: action.cards, ...auto } }
      : { type: "Passed", payload: { seat: action.seat, ...auto } },
  ];
  if (isGameOver(result.state)) {
    events.push({ type: "GameFinished", payload: { finishOrder: [...result.state.finished] } });
  }
  return { ok: true, events };
}

export const decidePlay = (state: RoomState, seat: number, cards: Card[]): Decision =>
  decideAction(state, { type: "play", seat, cards });

export const decidePass = (state: RoomState, seat: number): Decision =>
  decideAction(state, { type: "pass", seat });

/** The move for a player whose time ran out: pass, or lead the lowest legal single. */
export function decideAuto(state: RoomState): Decision {
  if (state.phase !== "playing" || !state.game) return no("GAME_NOT_PLAYING");
  const { whoseTurn: seat, table, requiredCard, hands } = state.game;
  if (table) return decideAction(state, { type: "pass", seat }, { auto: true });
  const lowest = [...(hands[seat] ?? [])].sort((a, b) => cardValue(a) - cardValue(b))[0];
  const card = requiredCard ?? lowest;
  return decideAction(state, { type: "play", seat, cards: card ? [card] : [] }, { auto: true });
}
