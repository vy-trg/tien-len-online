import { cardValue, type Card } from "@tien-len/rules";
import type { Socket } from "socket.io-client";
import type { StateView } from "../game/view";

export type Move = { type: "play"; cards: Card[] } | { type: "pass" };

/** Smallest legal single, else pass. Returns null when it is not this seat's turn. */
export function pickMove(view: StateView): Move | null {
  if (view.phase !== "playing" || view.whoseTurn !== view.seat) return null;
  if (view.requiredCard) return { type: "play", cards: [view.requiredCard] };
  const hand = [...view.hand].sort((a, b) => cardValue(a) - cardValue(b));
  if (view.table && view.table.cards.length > 1) return { type: "pass" };
  const toBeat = view.table?.cards[0];
  const pick = toBeat ? hand.find((c) => cardValue(c) > cardValue(toBeat)) : hand[0];
  return pick ? { type: "play", cards: [pick] } : { type: "pass" };
}

/**
 * Makes `socket` play by itself with pickMove. The delay keeps it under the server's
 * 10 events/second per-socket limit (a real client is limited by human speed).
 */
export function attachBot(socket: Socket, delayMs = 30): void {
  socket.on("state", (view: StateView) => {
    const move = pickMove(view);
    if (!move) return;
    setTimeout(() => {
      if (move.type === "play") socket.emit("game:play", { cards: move.cards });
      else socket.emit("game:pass");
    }, delayMs);
  });
}
