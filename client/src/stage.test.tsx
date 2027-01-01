import { act, fireEvent, render, screen } from "@testing-library/react";
import { card } from "@tien-len/rules";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";
import { createStore } from "./net/store";
import type { StateView } from "./protocol";
import { FakeSocket } from "./testing/fakeSocket";

const view = (over: Partial<StateView> = {}): StateView => ({
  phase: "playing",
  gameId: "room:1",
  seat: 0,
  host: 0,
  players: ["Me", "An"].map((name, seat) => ({
    seat,
    name,
    cardCount: 13,
    bot: false,
    difficulty: null,
    left: false,
    score: 0,
  })),
  hand: [card("9H"), card("3S")],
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
const finished = view({ phase: "finished", whoseTurn: null, finishOrder: [0, 1], hand: [] });

/** A phone of 390x844 in this browser window. */
function hold(width: number, height: number) {
  vi.stubGlobal("innerWidth", width);
  vi.stubGlobal("innerHeight", height);
  act(() => void dispatchEvent(new Event("resize")));
}

beforeEach(() => {
  localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
  vi.stubGlobal("screen", { width: 390, height: 844 });
  hold(390, 844);
});
afterEach(() => vi.unstubAllGlobals());

function open(first: StateView) {
  const socket = new FakeSocket();
  const app = render(<App store={createStore(socket)} bannerDelayMs={0} />);
  const next = (v: StateView) => act(() => socket.fire("state", v));
  act(() => socket.connectNow());
  next(first);
  return { ...app, socket, next };
}
const stage = () => document.querySelector<HTMLElement>(".stage");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("turns the table on an upright phone, and remembers the other choice on this phone", () => {
  const { unmount } = open(view());
  expect(stage()!.dataset).toMatchObject({ layout: "landscape", rotated: "true" });
  press("Table direction: Portrait");
  expect(stage()!.dataset.layout).toBe("portrait");
  expect(stage()!.dataset.rotated).toBeUndefined();
  unmount();
  open(view());
  expect(stage()!.dataset.layout).toBe("portrait");
  press("Table direction: Landscape");
  expect(stage()!.dataset.rotated).toBe("true");
});

it("keeps the selected cards when the phone is turned", () => {
  open(view());
  press("9 of hearts");
  hold(844, 390);
  expect(stage()!.dataset.rotated).toBeUndefined();
  expect(screen.queryByRole("button", { name: /Table direction/ })).toBeNull();
  expect(screen.getByRole("button", { name: "9 of hearts" }).getAttribute("aria-pressed")).toBe(
    "true",
  );
});

it("turns dialogs, toasts, the results and the full rules with the table", () => {
  const { socket, next } = open(view());
  press("Home");
  expect(stage()!.contains(screen.getByRole("dialog"))).toBe(true);
  press("Keep playing");
  act(() => socket.fire("player:left", { name: "Lan" }));
  expect(stage()!.contains(screen.getByText("Lan left."))).toBe(true);
  next(finished);
  expect(stage()!.contains(screen.getByRole("button", { name: "Play Again" }))).toBe(true);
  press("Rules");
  press("Read the full rules");
  expect(stage()!.querySelector(".rules")).not.toBeNull();
});

it("leaves the lobby and its full rules upright", () => {
  open(view({ phase: "lobby", whoseTurn: null, hand: [] }));
  expect(stage()).toBeNull();
  press("Rules");
  press("Read the full rules");
  expect(document.querySelector(".rules")).not.toBeNull();
  expect(stage()).toBeNull();
});

it("shows a lost connection in the place of the hint, and says it to screen readers", async () => {
  const { socket, next } = open(view());
  expect(document.querySelector<HTMLElement>(".selection")!.hidden).toBe(false);
  act(() => socket.dropNow());
  const note = screen.getByText("Reconnecting…");
  expect(note.closest(".message")).not.toBeNull();
  expect(note.getAttribute("role")).toBe("status");
  expect(document.querySelector<HTMLElement>(".selection")!.hidden).toBe(true);
  expect(document.querySelector(".felt")!.contains(note)).toBe(false);
  act(() => socket.connectNow());
  expect((await screen.findByText("Reconnected")).closest(".message")).not.toBeNull();
  next(finished);
  act(() => socket.dropNow());
  const banner = document.querySelector(".banner")!;
  expect(banner.closest(".results")).not.toBeNull();
  expect(banner.closest(".results-body, .actions, .top-bar")).toBeNull();
});

it("offers to take the seat back in the place of Pass and Play", () => {
  const { socket } = open(view());
  act(() => socket.dropNow("io server disconnect"));
  const button = screen.getByRole("button", { name: "Reconnect here" });
  expect(button.closest(".buttons")).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
  const calls = socket.connectCalls;
  fireEvent.click(button);
  expect(socket.connectCalls).toBeGreaterThan(calls);
});
