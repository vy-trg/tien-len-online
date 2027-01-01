import { card, type Card } from "@tien-len/rules";
import type { PlayerView, StateView, WaiterView, WaitingView } from "../protocol";

export const cards = (text: string): Card[] => (text === "" ? [] : text.split(" ").map(card));

export const player = (seat: number, over: Partial<PlayerView> = {}): PlayerView => ({
  seat,
  name: ["An", "Lan", "Minh", "Chi"][seat] ?? `P${seat}`,
  cardCount: 13,
  bot: false,
  difficulty: null,
  left: false,
  score: 0,
  ...over,
});

/** A game of four right after the deal; I sit on seat 0 and lead. */
export const viewOf = (over: Partial<StateView> = {}): StateView => ({
  phase: "playing",
  gameId: "room:1",
  seat: 0,
  host: 0,
  players: [0, 1, 2, 3].map((seat) => player(seat)),
  hand: cards("3S 4S 5S 6S 7S 8S 9S 10S JS QS KS AS 2S"),
  table: null,
  round: [],
  whoseTurn: 0,
  passed: [],
  disconnected: [],
  finishOrder: [],
  requiredCard: null,
  myStats: null,
  turnSeconds: null,
  clock: null,
  pause: null,
  myAuto: null,
  waiting: [],
  match: null,
  turn: null,
  ...over,
});

export const waiter = (id: number, over: Partial<WaiterView> = {}): WaiterView => ({
  id,
  name: ["Minh", "Bo", "Dung"][id] ?? `W${id}`,
  host: false,
  disconnected: false,
  back: false,
  score: 0,
  points: 0,
  replaces: null,
  ...over,
});

/** I am Minh and wait while An (host), Lan and two bots play. */
export const waitingViewOf = (over: Partial<WaitingView> = {}): WaitingView => ({
  phase: "playing",
  me: 0,
  gameId: "room:1",
  players: ["An", "Lan", "Bot 1", "Bot 2"].map((name, seat) => ({
    seat,
    name,
    bot: seat > 1,
    difficulty: seat > 1 ? "medium" : null,
    score: [3, 1, -1, -3][seat]!,
    points: 0,
    host: seat === 0,
    disconnected: false,
  })),
  waiting: [waiter(0, { replaces: 3 })],
  turnSeconds: 30,
  match: null,
  ...over,
});
