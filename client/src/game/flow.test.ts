import { describe, expect, it } from "vitest";
import type { StateView } from "../protocol";
import { cards, viewOf } from "../testing/view";
import { nextFlow, startFlow } from "./flow";

const calm = { connection: 1, stale: false, hidden: false, dealt: null };
const lobby = viewOf({ phase: "lobby", gameId: "room:0", whoseTurn: null, hand: [] });
const nine = { seat: 0, cards: cards("9H"), chop: false };
const over = (more: Partial<StateView> = {}) =>
  viewOf({ phase: "finished", whoseTurn: null, finishOrder: [0, 1, 2, 3], table: nine, ...more });

describe("nextFlow", () => {
  it("the first view after a load is only a start", () => {
    const flow = nextFlow(startFlow(null, 0), viewOf(), calm);
    expect(flow).toMatchObject({ step: 0, moves: 0, dealing: false, held: null });
  });

  it("deals once, and a play ends the deal", () => {
    const flow = nextFlow(startFlow(lobby, 1), viewOf(), calm);
    expect(flow).toMatchObject({ dealing: true, moves: 1 });
    const paused = nextFlow(flow, viewOf({ pause: { seat: 1, remainingMs: 9 } }), calm);
    expect(paused).toMatchObject({ dealing: true, moves: 1 });
    expect(nextFlow(flow, viewOf({ whoseTurn: 1, table: nine }), calm)).toMatchObject({
      dealing: false,
      moves: 2,
    });
    const again = nextFlow(startFlow(lobby, 1), viewOf(), { ...calm, dealt: "room:1" });
    expect(again).toMatchObject({ dealing: false, moves: 0 });
    expect(again.changes.turn).toBe(true);
  });

  it("holds the table after the last play, until a new game or nothing is there", () => {
    const flow = nextFlow(startFlow(viewOf(), 1), over(), calm);
    expect(flow).toMatchObject({ ended: true, won: true });
    expect(flow.held?.table).toEqual(nine);
    // News in the room does not change the table that is held.
    expect(nextFlow(flow, over({ disconnected: [2] }), calm).held).toBe(flow.held);
    expect(nextFlow(flow, viewOf({ gameId: "room:2" }), calm)).toMatchObject({
      held: null,
      ended: false,
      won: false,
    });
    expect(nextFlow(flow, null, calm).held).toBeNull();
  });

  it.each([
    ["after a reconnect", over(), { connection: 2 }],
    ["when the view may be old", over(), { stale: true }],
    ["while the tab is hidden", over(), { hidden: true }],
    ["when a leaver ended the game", over({ table: null }), {}],
  ])("does not hold the table %s", (_, view, circumstances) => {
    const flow = nextFlow(startFlow(viewOf(), 1), view, { ...calm, ...circumstances });
    expect(flow.held).toBeNull();
    expect(flow.moves).toBe(0);
  });
});
