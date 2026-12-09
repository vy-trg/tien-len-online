import { applyAction, fullDeck, isGameOver, startFirstGame, type Card } from "@tien-len/rules";
import type { ErrorCode } from "../errors";
import { deal } from "./deal";
import { MAX_PLAYERS, type GameEvent, type RoomState } from "./events";
import { cryptoRandomInt, shuffle, type RandomInt } from "./shuffle";

export type Decision = { ok: true; events: GameEvent[] } | { ok: false; code: ErrorCode };

const no = (code: ErrorCode): Decision => ({ ok: false, code });

export function decideJoin(state: RoomState, name: string, tokenHash: string): Decision {
  if (state.phase !== "lobby") return no("GAME_ALREADY_STARTED");
  if (state.players.length >= MAX_PLAYERS) return no("ROOM_FULL");
  const seat = state.players.length;
  return { ok: true, events: [{ type: "PlayerJoined", payload: { seat, name, tokenHash } }] };
}

export function decideStart(
  state: RoomState,
  seat: number,
  rand: RandomInt = cryptoRandomInt,
): Decision {
  if (seat !== 0) return no("NOT_HOST");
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

function decideAction(
  state: RoomState,
  action: { type: "play"; seat: number; cards: Card[] } | { type: "pass"; seat: number },
): Decision {
  if (state.phase !== "playing" || !state.game) return no("GAME_NOT_PLAYING");
  const result = applyAction(state.game, action);
  if (!result.ok) return no(result.reason);
  const events: GameEvent[] = [
    action.type === "play"
      ? { type: "Played", payload: { seat: action.seat, cards: action.cards } }
      : { type: "Passed", payload: { seat: action.seat } },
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
