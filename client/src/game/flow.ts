import type { StateView } from "../protocol";
import { changesBetween, NO_CHANGES, type Changes } from "./changes";

/** One card to everyone at a time, this many ms apart, each this long in the air. */
export const DEAL_STEP_MS = 80;
export const DEAL_FLIGHT_MS = 330;
/** The table stays this long after the last play of a game. */
export const HOLD_MS = 1000;

export interface Flow {
  /** The newest view. */
  readonly view: StateView | null;
  /** The connection it came through, or the last word that I still wait. */
  readonly connection: number;
  /** No view yet: I wait for the next game. */
  readonly waiting: boolean;
  readonly changes: Changes;
  /** Counts the views that changed something. */
  readonly step: number;
  /** Counts the changes that cards move for. */
  readonly moves: number;
  readonly dealing: boolean;
  /** A tap or a key ended the deal before the last card was there. */
  readonly dealSkipped: boolean;
  /** The table to keep on the screen for a moment, although the game is over. */
  readonly held: StateView | null;
  /** This game ended while it was on the screen. */
  readonly ended: boolean;
  /** Same, and I won it. */
  readonly won: boolean;
}

export const startFlow = (view: StateView | null, connection: number): Flow => ({
  view,
  connection,
  waiting: false,
  changes: NO_CHANGES,
  step: 0,
  moves: 0,
  dealing: false,
  dealSkipped: false,
  held: null,
  ended: false,
  won: false,
});

/** What to compare the first view of a game with if the game starts now. */
export const beforeDeal = (view: StateView): StateView => ({ ...view, phase: "lobby" });

interface Circumstances {
  connection: number;
  waiting?: boolean;
  /** The tab was hidden, and `view` may be older than what comes next. */
  stale: boolean;
  /** Nobody sees the tab. */
  hidden: boolean;
  /** The game that this tab dealt last. */
  dealt: string | null;
}

export function nextFlow(flow: Flow, view: StateView | null, now: Circumstances): Flow {
  const { connection, waiting = false, stale, hidden, dealt } = now;
  // For someone who waited here, the game starts now, like one that follows the lobby.
  const dealtIn = flow.waiting && view?.phase === "playing";
  const prev = dealtIn ? beforeDeal(view) : flow.view;
  if (!prev || !view || flow.connection !== connection) {
    // The counters go on, so that nothing takes an old number for a new one.
    const { step, moves } = flow;
    return { ...startFlow(view, connection), waiting: waiting && !view, step, moves };
  }
  const found = stale ? NO_CHANGES : changesBetween(prev, view);
  const changes = { ...found, deal: found.deal && dealt !== view.gameId };
  const { deal, play, chop, clear } = changes;
  const moved = play || chop || clear;
  const sameGame = prev.gameId === view.gameId;
  const over = sameGame && view.phase === "finished";
  // A game that someone ended by leaving has no last play to look at.
  const hold = over && (play || chop) && !hidden;
  return {
    view,
    connection,
    waiting: false,
    changes,
    step: flow.step + (Object.values(changes).includes(true) ? 1 : 0),
    moves: flow.moves + ((deal || moved) && !hidden ? 1 : 0),
    dealing: deal || (flow.dealing && sameGame && !moved && !over),
    dealSkipped: flow.dealSkipped && !deal,
    held: hold ? view : over ? flow.held : null,
    ended: over && (prev.phase === "playing" || flow.ended),
    won: changes.win || (over && flow.won),
  };
}
