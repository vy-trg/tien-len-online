import { type Card, cardValue } from "./cards";
import { beats } from "./beats";
import { classify, type ValidCombo } from "./combos";
import { firstGameLeader, laterGameLeader } from "./leader";

/**
 * Seats are numbered 0..seats-1 and play goes counter-clockwise:
 * the next seat after `seat` is (seat - 1 + seats) % seats.
 */
export const nextSeat = (seat: number, seats: number): number => (seat - 1 + seats) % seats;

export interface TablePlay {
  readonly seat: number;
  readonly cards: readonly Card[];
  readonly combo: ValidCombo;
}

export interface GameState {
  readonly seats: number;
  /** Indexed by seat. */
  readonly hands: readonly (readonly Card[])[];
  readonly whoseTurn: number;
  /** The play to beat; null when whoseTurn is leading a new round. */
  readonly table: TablePlay | null;
  /** Seats that passed in the current round (locked out until it ends). */
  readonly passed: readonly number[];
  /** Seats in the order they emptied their hand. Complete (length === seats) when the game is over. */
  readonly finished: readonly number[];
  /**
   * Seats that left while they still had cards, in the order they left; missing while there are
   * none. Their cards stay in `hands`, out of play. They join `finished` when the game is over.
   */
  readonly left?: readonly number[];
  readonly isFirstGameFirstPlay: boolean;
  /** The card the very first play of the first game must include. */
  readonly requiredCard: Card | null;
}

export type Action =
  | { readonly type: "play"; readonly seat: number; readonly cards: readonly Card[] }
  | { readonly type: "pass"; readonly seat: number };

export const REJECT_REASONS = [
  "NOT_YOUR_TURN",
  "INVALID_COMBO",
  "DOES_NOT_BEAT",
  "MUST_INCLUDE_REQUIRED_CARD",
  "PASSED_THIS_ROUND",
  "CARDS_NOT_IN_HAND",
  "CANNOT_PASS_WHEN_LEADING",
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export type Result = { ok: true; state: GameState } | { ok: false; reason: RejectReason };

const reject = (reason: RejectReason): Result => ({ ok: false, reason });

export function startFirstGame(hands: readonly (readonly Card[])[]): GameState {
  const { seat, requiredCard } = firstGameLeader(hands);
  return {
    seats: hands.length,
    hands,
    whoseTurn: seat,
    table: null,
    passed: [],
    finished: [],
    isFirstGameFirstPlay: true,
    requiredCard,
  };
}

export function startLaterGame(
  hands: readonly (readonly Card[])[],
  previousFinishOrder: readonly number[],
): GameState {
  return {
    seats: hands.length,
    hands,
    whoseTurn: laterGameLeader(previousFinishOrder),
    table: null,
    passed: [],
    finished: [],
    isFirstGameFirstPlay: false,
    requiredCard: null,
  };
}

export const isGameOver = (state: GameState): boolean => state.finished.length >= state.seats;

const HAND_SIZE = 13;

/**
 * Whether the game still waits for its very first play. A player who left before it does not matter:
 * their cards stay in `hands`.
 */
export const nobodyHasPlayed = (state: GameState): boolean =>
  state.hands.every((hand) => hand.length === HAND_SIZE);

/** Next seat counter-clockwise after `from` that satisfies `ok`, or undefined if none does. */
function findSeat(from: number, seats: number, ok: (seat: number) => boolean): number | undefined {
  let seat = from;
  for (let i = 0; i < seats; i++) {
    seat = nextSeat(seat, seats);
    if (ok(seat)) return seat;
  }
  return undefined;
}

/** Whether the seat takes no more part in the game: out of cards, or gone. */
const isOut = ({ finished, left }: GameState, seat: number): boolean =>
  finished.includes(seat) || (left?.includes(seat) ?? false);

/**
 * Completes the finish order once one player at most still has cards. The places of those who left
 * come last: whoever left first is at the bottom.
 */
function finishIfOver(state: GameState): GameState {
  const { finished, left = [] } = state;
  const playing = state.hands.map((_, s) => s).filter((s) => !isOut(state, s));
  if (playing.length > 1) return state;
  return {
    ...state,
    requiredCard: null,
    finished: [...finished, ...playing, ...[...left].reverse()],
  };
}

/** Decides whose turn it is next, ending the round if nobody else can respond to the table play. */
function advance(state: GameState, from: number): GameState {
  const { seats, table, passed } = state;
  const inRound = (seat: number) => !isOut(state, seat) && !passed.includes(seat);

  if (table) {
    const responder = findSeat(from, seats, (s) => inRound(s) && s !== table.seat);
    if (responder !== undefined) return { ...state, whoseTurn: responder };
  }
  // Round over: the last player to play leads, or the next seat still in the game if they are out.
  const last = table?.seat ?? from;
  const leader = isOut(state, last) ? findSeat(last, seats, (s) => !isOut(state, s)) : last;
  return { ...state, table: null, passed: [], whoseTurn: leader ?? from };
}

export function applyAction(state: GameState, action: Action): Result {
  const { seat } = action;
  if (state.passed.includes(seat)) return reject("PASSED_THIS_ROUND");
  if (isGameOver(state) || seat !== state.whoseTurn || state.finished.includes(seat)) {
    return reject("NOT_YOUR_TURN");
  }

  if (action.type === "pass") {
    if (!state.table) return reject("CANNOT_PASS_WHEN_LEADING");
    return { ok: true, state: advance({ ...state, passed: [...state.passed, seat] }, seat) };
  }

  const hand = state.hands[seat] ?? [];
  const values = action.cards.map(cardValue);
  const owned =
    new Set(values).size === values.length &&
    values.every((v) => hand.some((c) => cardValue(c) === v));
  if (!owned) return reject("CARDS_NOT_IN_HAND");

  const combo = classify(action.cards);
  if (combo.type === "invalid") return reject("INVALID_COMBO");

  const { requiredCard, table } = state;
  if (requiredCard && !values.includes(cardValue(requiredCard))) {
    return reject("MUST_INCLUDE_REQUIRED_CARD");
  }
  if (table && !beats(table.combo, combo)) return reject("DOES_NOT_BEAT");

  const newHand = hand.filter((c) => !values.includes(cardValue(c)));
  const hands = state.hands.map((h, i) => (i === seat ? newHand : h));

  const next = finishIfOver({
    ...state,
    hands,
    finished: newHand.length === 0 ? [...state.finished, seat] : state.finished,
    table: { seat, cards: action.cards, combo },
    isFirstGameFirstPlay: false,
    requiredCard: null,
  });
  return { ok: true, state: isGameOver(next) ? next : advance(next, seat) };
}

/**
 * Takes a player with cards out of the game for good; whoever is out already changes nothing. A play
 * of theirs on the table still has to be beaten. If they had to open the first game, the lowest card
 * among the others opens it.
 */
export function leaveGame(state: GameState, seat: number): GameState {
  if (isGameOver(state) || isOut(state, seat)) return state;
  const next = finishIfOver({
    ...state,
    left: [...(state.left ?? []), seat],
    passed: state.passed.filter((s) => s !== seat),
  });
  if (isGameOver(next) || seat !== state.whoseTurn) return next;
  if (!state.requiredCard) return advance(next, seat);
  const opener = firstGameLeader(next.hands.map((hand, s) => (isOut(next, s) ? [] : hand)));
  return { ...next, whoseTurn: opener.seat, requiredCard: opener.requiredCard };
}
