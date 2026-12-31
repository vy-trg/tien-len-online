import { useEffect, useRef } from "react";
import type { Cue } from "../audio";
import { useSound } from "../components/Sound";
import { ticksLeft } from "./changes";
import { DEAL_STEP_MS, type Flow } from "./flow";

const TURN_DELAY = 0.25;
/** States closer together than this arrived at once; only the last one is heard. */
const AT_ONCE_MS = 100;

const isHidden = () => document.visibilityState === "hidden";

interface Clock {
  /** When the view arrived, or null while it may be out of date. */
  clockFrom?: number | null;
  /** My move for this turn is on its way. */
  moved?: boolean;
}

/** Plays the sounds of the game. While the tab is hidden, only that my turn started. */
export function useGameSounds(flow: Flow, { clockFrom = null, moved = false }: Clock = {}) {
  const { play } = useSound();
  const { view, step, dealing, held, won } = flow;
  const played = useRef(0);
  const last = useRef({ at: 0, stop: () => {} });
  /** My turn started with the deal; it is heard once the cards are there. */
  const turnAfterDeal = useRef(false);

  useEffect(() => {
    if (played.current === step) return;
    played.current = step;
    const { changes } = flow;
    turnAfterDeal.current = changes.turn && flow.dealing;
    const cues: Cue[] = [];
    if (!isHidden()) {
      if (changes.play) cues.push({ sound: "play" });
      if (changes.chop) cues.push({ sound: "chop" });
      if (changes.clear) cues.push({ sound: "clear" });
    }
    if (changes.turn && !flow.dealing) {
      cues.push({ sound: "turn", delay: cues.length > 0 ? TURN_DELAY : 0 });
    }
    if (cues.length === 0) return;
    const now = Date.now();
    if (now - last.current.at < AT_ONCE_MS) last.current.stop();
    last.current = { at: now, stop: play(cues) };
  }, [step, flow, play]);

  const cardCount = view?.hand.length ?? 0;
  useEffect(() => {
    if (dealing) {
      if (isHidden()) return;
      const deal = Array.from({ length: cardCount }, (_, index) => ({
        sound: "deal" as const,
        index,
        delay: (index * DEAL_STEP_MS) / 1000,
      }));
      return play(deal);
    }
    if (turnAfterDeal.current) play([{ sound: "turn", delay: TURN_DELAY }]);
    turnAfterDeal.current = false;
    // The hand only changes with a play, which ends the deal.
  }, [dealing, cardCount, play]);

  const celebrate = won && !held;
  useEffect(() => {
    if (celebrate && !isHidden()) play([{ sound: "win" }]);
  }, [celebrate, play]);

  const mine = view?.phase === "playing" && view.whoseTurn === view.seat;
  const runsOutAt =
    mine && view.clock && !view.pause && !moved && clockFrom !== null
      ? clockFrom + view.clock.remainingMs
      : null;
  const turnId = `${view?.gameId}/${view?.turn}`;
  const ticked = useRef("");
  useEffect(() => {
    if (runsOutAt === null) return;
    const timers = ticksLeft(runsOutAt - Date.now()).map(({ second, inMs }) =>
      setTimeout(() => {
        // A new state in the same turn starts the timers again, a little earlier or later.
        const id = `${turnId}/${second}`;
        if (ticked.current === id || isHidden()) return;
        ticked.current = id;
        play([{ sound: "tick" }]);
      }, inMs),
    );
    return () => timers.forEach(clearTimeout);
  }, [runsOutAt, turnId, play]);
}
