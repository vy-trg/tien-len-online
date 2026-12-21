import { useEffect, useState, type CSSProperties } from "react";
import { readSession, writeSession } from "../storage";

const KEY = "tienlen.confetti";
const PIECES = 48;
/** Pieces keep falling until then; the last second is a fade-out (see .confetti in the CSS). */
const DURATION_MS = 6000;

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const COLOURS = ["var(--accent)", "var(--felt)", "var(--danger)", "var(--focus)"];

/** Falls once per game: the last celebrated gameId is remembered, so a reload does not repeat it. */
export function Confetti({ gameId }: { gameId: string }) {
  const [show, setShow] = useState(() => readSession(KEY) !== gameId && !prefersReducedMotion());
  useEffect(() => writeSession(KEY, gameId), [gameId]);
  useEffect(() => {
    const id = setTimeout(() => setShow(false), DURATION_MS);
    return () => clearTimeout(id);
  }, []);
  if (!show) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: PIECES }, (_, i) => (
        <i
          key={i}
          style={
            {
              // Fixed "random" spread, so rendering stays pure.
              left: `${(i * 37) % 100}%`,
              background: COLOURS[i % COLOURS.length],
              animationDelay: `${(i * 53) % 700}ms`,
              animationDuration: `${1800 + ((i * 97) % 500)}ms`,
              "--drift": `${((i * 29) % 120) - 60}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
