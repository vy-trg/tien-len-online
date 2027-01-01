import {
  applyAction,
  cardValue,
  fullDeck,
  firstGameLeader,
  isGameOver,
  laterGameLeader,
  leaveGame,
  startFirstGame,
  type Card,
} from "@tien-len/rules";
import type { ErrorCode } from "../errors";
import { deal } from "./deal";
import {
  humansIn,
  MAX_PLAYERS,
  nextPlaces,
  replacedBots,
  wantToPlay,
  type Difficulty,
  type GameEvent,
  type Place,
  type RoomState,
  type TurnSeconds,
} from "./events";
import type { MatchTarget } from "./match";
import { cryptoRandomInt, shuffle, type RandomInt } from "./shuffle";

export type Decision = { ok: true; events: GameEvent[] } | { ok: false; code: ErrorCode };

const no = (code: ErrorCode): Decision => ({ ok: false, code });

const isHost = ({ host, waitingHost }: RoomState, who: Place): boolean =>
  typeof who === "number" ? waitingHost === undefined && who === host : who.waiting === waitingHost;

/**
 * In the lobby the new player gets a seat at once; if bots took the last ones, the bot added last
 * makes room. After that they wait for the next game. `known`: the hash of a token they had in this
 * room before. It gives back the points of someone who left, or, if it did that already, the place
 * they have now. Any other token counts as none.
 */
export function decideJoin(
  state: RoomState,
  name: string,
  tokenHash: string,
  known?: string,
): Decision {
  const isBack = (p: { cameWith?: string }) => known !== undefined && p.cameWith === known;
  if (known !== undefined && (state.players.some(isBack) || state.waiting.some(isBack))) {
    return { ok: true, events: [{ type: "TokenReplaced", payload: { old: known, tokenHash } }] };
  }
  if (humansIn(state) >= MAX_PLAYERS) return no("ROOM_FULL");
  const restores = state.former.some((f) => f.tokenHash === known) ? { restores: known } : {};
  if (state.phase !== "lobby") {
    const payload = { id: state.waiterCount, name, tokenHash, ...restores };
    return { ok: true, events: [{ type: "WaiterJoined", payload }] };
  }
  const events: GameEvent[] = [];
  let seat = state.players.length;
  const lastBot = state.players.filter((p) => p.bot).at(-1);
  if (seat >= MAX_PLAYERS && lastBot) {
    events.push({ type: "PlayerLeft", payload: { seat: lastBot.seat } });
    seat--;
  }
  events.push({ type: "PlayerJoined", payload: { seat, name, tokenHash, ...restores } });
  return { ok: true, events };
}

/** The first number no bot has: the bots before it may have given up their seats. */
function botName(state: RoomState): string {
  const names = state.players.filter((p) => p.bot).map((p) => p.name);
  let n = 1;
  while (names.includes(`Bot ${n}`)) n++;
  return `Bot ${n}`;
}

export function decideAddBot(state: RoomState, who: Place, difficulty: Difficulty): Decision {
  if (!isHost(state, who)) return no("NOT_HOST");
  if (state.phase === "playing") return no("GAME_ALREADY_STARTED");
  if (wantToPlay(state) >= MAX_PLAYERS) return no("ROOM_FULL");
  return {
    ok: true,
    events: [
      {
        type: "PlayerJoined",
        payload: { seat: state.players.length, name: botName(state), bot: true, difficulty },
      },
    ],
  };
}

export function decideSetTimer(
  state: RoomState,
  who: Place,
  seconds: TurnSeconds | null,
): Decision {
  if (!isHost(state, who)) return no("NOT_HOST");
  if (state.phase === "playing") return no("GAME_ALREADY_STARTED");
  if (seconds === (state.turnSeconds ?? null)) return { ok: true, events: [] };
  return { ok: true, events: [{ type: "TimerSet", payload: { seconds } }] };
}

export function decideSetMatch(state: RoomState, who: Place, target: MatchTarget | null): Decision {
  if (!isHost(state, who)) return no("NOT_HOST");
  if (state.phase === "playing") return no("GAME_ALREADY_STARTED");
  if (target === (state.match?.target ?? null)) return { ok: true, events: [] };
  return { ok: true, events: [{ type: "MatchSet", payload: { target } }] };
}

/** The host chooses the bot that gives its seat to this waiter in the next game. */
export function decidePickBot(
  state: RoomState,
  who: Place,
  waiting: number,
  seat: number,
): Decision {
  if (!isHost(state, who)) return no("NOT_HOST");
  if (state.phase !== "finished") return no("GAME_NOT_FINISHED");
  const now = replacedBots(state).get(waiting);
  // Someone may have left a moment ago, so that no bot has to go any more.
  if (typeof now !== "number" || !state.players[seat]?.bot) return no("CANNOT_REPLACE");
  if (now === seat) return { ok: true, events: [] };
  return { ok: true, events: [{ type: "BotPicked", payload: { waiting, seat } }] };
}

/** Leaving while waiting. The first other waiter who is connected takes over as host. */
export function decideStopWaiting(
  state: RoomState,
  id: number,
  connected: ReadonlySet<number>,
): Decision {
  const host = state.waitingHost === id ? firstWaiter(state, connected, id) : undefined;
  return {
    ok: true,
    events: [{ type: "WaiterLeft", payload: host === undefined ? { id } : { id, host } }],
  };
}

const firstWaiter = (state: RoomState, connected: ReadonlySet<number>, except?: number) => {
  const others = state.waiting.filter((w) => w.id !== except);
  return (others.find((w) => connected.has(w.id)) ?? others[0])?.id;
};

/**
 * In the lobby the seat is freed and later seats shift down. After that the seat is only marked
 * left; if it was the host's, the lowest-numbered connected human takes over (or, if nobody is
 * connected, the lowest-numbered human still in the room). Only if nobody with a seat is left, it
 * goes to someone who waits. During a game this can end it.
 */
export function decideLeave(
  state: RoomState,
  seat: number,
  connected: ReadonlySet<number> = new Set(),
  connectedWaiters: ReadonlySet<number> = new Set(),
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
  const waitingHost = others.length === 0 ? firstWaiter(state, connectedWaiters) : undefined;
  const payload = {
    seat,
    phase,
    ...(host !== undefined && { host }),
    ...(waitingHost !== undefined && { waitingHost }),
  };
  const events: GameEvent[] = [{ type: "PlayerLeft", payload }];
  const after = phase === "playing" && state.game && leaveGame(state.game, seat);
  if (after && isGameOver(after)) {
    events.push({ type: "GameFinished", payload: { finishOrder: [...after.finished] } });
  }
  return { ok: true, events };
}

export function decideStart(
  state: RoomState,
  who: Place,
  rand: RandomInt = cryptoRandomInt,
): Decision {
  if (!isHost(state, who)) return no("NOT_HOST");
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
 * "Play again" for everyone who is still in the room or waits: the best of them in the last game
 * leads, and there is no required card. Who was not in it has no place, so they never lead, unless
 * nobody of that game plays on: then the lowest card leads.
 */
export function decideRestart(
  state: RoomState,
  who: Place,
  rand: RandomInt = cryptoRandomInt,
): Decision {
  if (!isHost(state, who)) return no("NOT_HOST");
  if (state.phase !== "finished" || !state.game) return no("GAME_NOT_FINISHED");
  const places = nextPlaces(state);
  if (places.length < 2) return no("NOT_ENOUGH_PLAYERS");
  const { hands } = deal(shuffle(fullDeck(), rand), places.length);
  const known = state.game.finished.filter((s) => places.includes(s));
  const leader =
    known.length > 0 ? places.indexOf(laterGameLeader(known)) : firstGameLeader(hands).seat;
  const payload = { hands, leader, requiredCard: null };
  const same = places.length === state.players.length && places.every((p, i) => p === i);
  return {
    ok: true,
    events: [{ type: "GameStarted", payload: same ? payload : { ...payload, seats: places } }],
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
