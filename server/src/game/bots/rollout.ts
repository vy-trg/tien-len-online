import {
  beats,
  cardValue,
  classify,
  legalPlays,
  nextSeat,
  type Card,
  type ValidCombo,
} from "@tien-len/rules";
import type { Difficulty } from "../events";
import { Planner } from "./plan";

const TWO = 15;

interface Play {
  readonly mask: number;
  readonly combo: ValidCombo;
  /** 2s and combos that can chop: medium keeps them for later. */
  readonly power: boolean;
}

/**
 * A dealt hand prepared for many fast playouts. What is left of it is a bitmask, so its plays
 * and its plan are worked out once and shared by every playout from the same deal.
 */
export interface Player {
  readonly planner: Planner;
  /** Every play of the full hand, in legalPlays order. */
  readonly plays: readonly Play[];
  readonly byMask: ReadonlyMap<number, Play>;
}

export function playerOf(hand: readonly Card[]): Player {
  const planner = new Planner(hand);
  const plays = legalPlays(hand, null, null).map((cards): Play => {
    const combo = classify(cards) as ValidCombo;
    const power =
      combo.type === "four" || combo.type === "doubleStraight" || combo.high.rank === TWO;
    return { mask: planner.maskOf(cards), combo, power };
  });
  return { planner, plays, byMask: new Map(plays.map((p) => [p.mask, p])) };
}

const isRun = (p: Play) => p.combo.type === "straight" || p.combo.type === "doubleStraight";

function lead(p: Player, left: number, danger: boolean): Play {
  const groups = p.planner.planMasks(left).map((m) => p.byMask.get(m) as Play);
  const usable = groups.filter((g) => !g.power);
  const from = usable.length > 0 ? usable : groups;
  if (!danger) return from[0] as Play;
  return from.reduce((best, g) => {
    const longer = g.combo.length - best.combo.length;
    return longer > 0 || (longer === 0 && cardValue(g.combo.high) > cardValue(best.combo.high))
      ? g
      : best;
  });
}

function answer(p: Player, left: number, table: ValidCombo, danger: boolean): Play | null {
  const base = p.planner.cost(left);
  let strongest: Play | null = null;
  const cheap: Play[] = [];
  for (const play of p.plays) {
    if ((play.mask & left) !== play.mask || !beats(table, play.combo)) continue;
    if (play.mask === left) return play;
    if (danger) {
      if (!strongest || cardValue(play.combo.high) > cardValue(strongest.combo.high)) {
        strongest = play;
      }
      continue;
    }
    const after = p.planner.cost(left & ~play.mask);
    if (play.power && after > 1) continue;
    if (after === base - 1) return play;
    if (after === base) cheap.push(play);
  }
  if (danger || cheap.length === 0) return strongest;
  const runs = p.planner.planMasks(left).filter((m) => isRun(p.byMask.get(m) as Play));
  return cheap.find((c) => !runs.some((r) => r & c.mask && r !== c.mask)) ?? null;
}

/** The medium bot's move, on bitmasks. rollout.test.ts checks it plays like chooseMediumMove. */
function mediumPlay(
  p: Player,
  left: number,
  table: ValidCombo | null,
  danger: boolean,
): Play | null {
  if (table) return answer(p, left, table, danger);
  return p.byMask.get(left) ?? lead(p, left, danger);
}

/** The easy bot's move: its lowest single, or its lowest play of the table's own kind. */
function easyPlay(p: Player, left: number, table: ValidCombo | null): Play | null {
  const fits = (c: ValidCombo) =>
    !table || (c.type === table.type && c.length === table.length && beats(table, c));
  return p.plays.find((play) => (play.mask & left) === play.mask && fits(play.combo)) ?? null;
}

/** The public shape of a position; BotView plus whose turn it is fits it. */
export interface Position {
  readonly seats: number;
  readonly whoseTurn: number;
  readonly table: { readonly seat: number; readonly combo: ValidCombo } | null;
  readonly passed: readonly number[];
  readonly finished: readonly number[];
  /** Out of the game with cards; they come last. */
  readonly left?: readonly number[];
  /** Each seat's bot level; null for a human. */
  readonly levels: readonly (Difficulty | null)[];
}

const bitCount = (mask: number) => {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
};

/**
 * Plays the position to the end and returns the place of `me` (0 = first). Easy bots play like
 * easy; medium bots, hard bots (too slow to simulate) and humans play like medium.
 * `first`, if given, replaces the first move: a mask of cards, or 0 to pass.
 */
export function finishingPlace(
  position: Position,
  players: readonly Player[],
  me: number,
  first?: number,
): number {
  const { seats, left: gone = [] } = position;
  const left = players.map((p) => p.planner.full);
  const counts = left.map(bitCount);
  const done = left.map((_, s) => position.finished.includes(s) || gone.includes(s));
  const passed = left.map((_, s) => position.passed.includes(s));
  let finished = position.finished.length;
  let table: ValidCombo | null = position.table?.combo ?? null;
  let tableSeat = position.table?.seat ?? -1;
  let seat = position.whoseTurn;
  let forced = first;

  if (done[me]) return position.finished.indexOf(me);
  for (;;) {
    const player = players[seat] as Player;
    const mine = left[seat] as number;
    let play: Play | null;
    if (forced !== undefined) {
      play = player.byMask.get(forced) ?? null;
      forced = undefined;
    } else if (position.levels[seat] === "easy") {
      play = easyPlay(player, mine, table);
    } else {
      let danger = false;
      for (let s = 0; s < seats; s++) {
        if (s !== seat && !done[s] && (counts[s] as number) <= 3) danger = true;
      }
      play = mediumPlay(player, mine, table, danger);
    }

    if (play) {
      left[seat] = mine & ~play.mask;
      counts[seat] = (counts[seat] as number) - play.combo.length;
      table = play.combo;
      tableSeat = seat;
      if (left[seat] === 0) {
        if (seat === me) return finished;
        done[seat] = true;
        finished++;
        // Only `me` still has cards.
        if (finished + gone.length === seats - 1) return finished;
      }
    } else {
      passed[seat] = true;
    }

    // Same turn order as advance() in the rules package.
    let next = -1;
    for (let s = nextSeat(seat, seats), i = 0; i < seats; s = nextSeat(s, seats), i++) {
      if (!done[s] && !passed[s] && s !== tableSeat) {
        next = s;
        break;
      }
    }
    if (next < 0) {
      next = tableSeat;
      while (done[next]) next = nextSeat(next, seats);
      table = null;
      passed.fill(false);
    }
    seat = next;
  }
}
