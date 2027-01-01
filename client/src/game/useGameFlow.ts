import { useCallback, useEffect, useRef, useState } from "react";
import type { StateView } from "../protocol";
import { readSession, writeSession } from "../storage";
import {
  beforeDeal,
  DEAL_FLIGHT_MS,
  DEAL_STEP_MS,
  HOLD_MS,
  nextFlow,
  startFlow,
  type Flow,
} from "./flow";

const DEALT_KEY = "tienlen.dealt";
const CARDS = 13;
const DEAL_MS = (CARDS - 1) * DEAL_STEP_MS + DEAL_FLIGHT_MS;

const isHidden = () => document.visibilityState === "hidden";

interface Options {
  /** Changes when a lost connection is back; the first view after that is a new start. */
  connection?: number;
  /** There is no view because the player waits for the next game. */
  waiting?: boolean;
  /** `view` may be older than what comes next. */
  stale?: boolean;
  /** The first view is a game that starts now, not one that was joined late. */
  startsNow?: boolean;
}

/** What happens in the game on the screen, from one view to the next. */
export function useGameFlow(
  view: StateView | null,
  { connection = 0, waiting = false, stale = false, startsNow = false }: Options = {},
) {
  const advance = (from: Flow) =>
    nextFlow(from, view, {
      connection,
      waiting,
      stale: stale && !isHidden(),
      hidden: isHidden(),
      dealt: readSession(DEALT_KEY),
    });
  const [stored, setFlow] = useState(() =>
    startsNow && view
      ? advance(startFlow(beforeDeal(view), connection))
      : startFlow(view, connection),
  );
  let flow = stored;
  // During rendering, so that no frame shows the results before the table is held.
  const same = stored.view === view && stored.connection === connection;
  if (!same || stored.waiting !== (waiting && !view)) {
    flow = advance(stored);
    setFlow(flow);
  }

  const { dealing, held } = flow;
  const gameId = view?.gameId;
  useEffect(() => {
    if (!dealing || gameId === undefined) return;
    writeSession(DEALT_KEY, gameId);
    return untilSkipped(DEAL_MS, "pointerdown", (dealSkipped) =>
      setFlow((f) => ({ ...f, dealing: false, dealSkipped })),
    );
  }, [dealing, gameId]);
  useEffect(() => {
    if (!held) return;
    // Not pointerdown: the click after it would press a button of the results.
    return untilSkipped(HOLD_MS, "click", () => setFlow((f) => ({ ...f, held: null })));
  }, [held]);

  const focused = useRef<string | null>(null);
  /** True once per game that ended here: the results then take the focus from the table. */
  const { ended } = flow;
  const takeFocus = useCallback(() => {
    if (!ended || gameId === undefined || focused.current === gameId) return false;
    focused.current = gameId;
    return true;
  }, [ended, gameId]);

  return { flow, takeFocus };
}

/** Calls `end` after `ms`, or at the first tap or key; it is told which. */
function untilSkipped(
  ms: number,
  tap: "pointerdown" | "click",
  end: (skipped: boolean) => void,
): () => void {
  const skip = () => end(true);
  const onKey = (event: KeyboardEvent) => {
    if (!event.repeat) skip();
  };
  const id = setTimeout(() => end(false), ms);
  // Capture: the tap that caused this is already past the document and does not count.
  document.addEventListener(tap, skip, true);
  document.addEventListener("keydown", onKey, true);
  return () => {
    clearTimeout(id);
    document.removeEventListener(tap, skip, true);
    document.removeEventListener("keydown", onKey, true);
  };
}

/** For the part of the results that says how the game ended: focused once, so it is read once. */
export function useFocusOnce(takeFocus: (() => boolean) | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takeFocus?.()) ref.current?.focus();
  }, [takeFocus]);
  return ref;
}
