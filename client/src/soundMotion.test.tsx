import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seededRandomInt } from "../../server/src/game/prng";
import { App } from "./App";
import { SoundProvider } from "./components/Sound";
import { Stage } from "./components/Stage";
import { I18nProvider } from "./i18nContext";
import { createStore } from "./net/store";
import type { StateView, WaitingView } from "./protocol";
import { Practice } from "./screens/Practice";
import { FakeAudioContext } from "./testing/fakeAudio";
import { FakeSocket } from "./testing/fakeSocket";
import { cards, player, viewOf, waitingViewOf } from "./testing/view";

const heard: string[] = [];
vi.mock("./sounds", () => ({
  createSounds: () => (sound: string, delay: number) =>
    heard.push(sound === "turn" && delay ? "turn later" : sound),
}));
/** What was heard since the last call; the cards of a deal are counted. */
const sounds = () => {
  const all = heard.splice(0);
  const deals = all.filter((s) => s === "deal").length;
  return [...(deals ? [`deal x${deals}`] : []), ...all.filter((s) => s !== "deal")];
};

const lobby = viewOf({ phase: "lobby", gameId: "room:0", whoseTurn: null, hand: [] });
const table = (text: string, seat = 1, chop = false) => ({ seat, cards: cards(text), chop });
const lan = viewOf({ whoseTurn: 1 });
const over = (more: Partial<StateView> = {}) =>
  viewOf({
    phase: "finished",
    whoseTurn: null,
    hand: [],
    finishOrder: [0, 1, 2, 3],
    table: table("9H", 0),
    ...more,
  });

let hidden = false;
const setHidden = (next: boolean) => {
  hidden = next;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const tap = () => {
  fireEvent.pointerDown(document.body);
  fireEvent.click(document.body);
};
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.useFakeTimers();
  heard.length = 0;
  hidden = false;
  FakeAudioContext.made = [];
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() =>
    hidden ? "hidden" : "visible",
  );
  localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** In a room, with `first` on the screen and the sound unlocked. */
async function open(first: StateView | WaitingView) {
  const socket = new FakeSocket();
  render(<App store={createStore(socket)} bannerDelayMs={0} />);
  const next = async (...views: StateView[]) => {
    act(() => views.forEach((v) => socket.fire("state", v)));
    await wait(0);
  };
  act(() => socket.connectNow());
  await wait(0);
  act(() => socket.fire("me" in first ? "waiting" : "state", first));
  await wait(0);
  tap();
  act(() => FakeAudioContext.made[0]!.run());
  await wait(200);
  return { socket, next };
}

describe("sounds in a room", () => {
  it("nothing for the first view, then each play, chop and cleared table", async () => {
    const { next } = await open(lan);
    expect(sounds()).toEqual([]);
    await next(viewOf({ whoseTurn: 2, table: table("2H") }));
    expect(sounds()).toEqual(["play"]);
    await wait(700);
    await next(viewOf({ whoseTurn: 0, table: table("5S 5C 5D 5H", 2, true) }));
    expect(sounds()).toEqual(["chop", "turn later"]);
    await wait(700);
    await next(viewOf({ whoseTurn: 2 }));
    expect(sounds()).toEqual(["clear"]);
  });

  it("a card of the deal for each of mine, then my turn", async () => {
    const { next } = await open(lobby);
    await next(viewOf());
    expect(sounds()).toEqual(["deal x13"]);
    await wait(1200);
    expect(sounds()).toEqual([]);
    await wait(200);
    expect(sounds()).toEqual(["turn later"]);
  });

  it("a tap ends the deal at once", async () => {
    const { next } = await open(lobby);
    await next(viewOf());
    sounds();
    tap();
    await wait(0);
    expect(sounds()).toEqual(["turn later"]);
  });

  it("only the last of several views that arrive at once", async () => {
    const { next } = await open(lan);
    await next(
      viewOf({ whoseTurn: 2, table: table("4H") }),
      viewOf({ whoseTurn: 3, table: table("9H", 2) }),
      viewOf({ whoseTurn: 0, table: table("JH", 3) }),
    );
    expect(sounds()).toEqual(["play", "turn later"]);
  });

  it("nothing for what was missed while the connection was lost", async () => {
    const { socket, next } = await open(lan);
    act(() => socket.dropNow());
    act(() => socket.connectNow());
    await next(viewOf({ whoseTurn: 0, table: table("9H") }));
    expect(sounds()).toEqual([]);
    await next(viewOf({ whoseTurn: 2, table: table("JH", 0) }));
    expect(sounds()).toEqual(["play"]);
  });

  it("only my turn while the tab is hidden", async () => {
    const { next } = await open(lan);
    setHidden(true);
    await next(viewOf({ whoseTurn: 2, table: table("4H") }));
    expect(sounds()).toEqual([]);
    await next(viewOf({ whoseTurn: 0, table: table("9H", 2) }));
    expect(sounds()).toEqual(["turn"]);
  });

  describe("the last seconds", () => {
    const clock = (remainingMs: number) => ({ remainingMs, totalMs: 30_000 });
    const mine = (more: Partial<StateView> = {}) =>
      viewOf({ table: table("3C"), turn: 7, clock: clock(6000), ...more });
    const move = async () => {
      fireEvent.click(button("Pass"));
      await wait(0);
    };

    it("tick once each, also when a new view of the same turn comes in between", async () => {
      const { next } = await open(mine());
      await wait(1900);
      expect(sounds()).toEqual(["tick", "tick"]);
      await next(mine({ clock: clock(4050), disconnected: [2] }));
      await wait(4200);
      expect(sounds()).toEqual(["tick", "tick", "tick"]);
    });

    it("are silent in a pause, and in the turn of someone else", async () => {
      const { next } = await open(mine({ pause: { seat: 1, remainingMs: 60_000 } }));
      await wait(7000);
      await next(mine({ whoseTurn: 1 }));
      await wait(7000);
      expect(sounds()).toEqual([]);
    });

    it("stop when I move, and go on if the server refuses it", async () => {
      const { socket } = await open(mine());
      socket.answers["game:pass"] = { ok: false, code: "UNKNOWN" };
      await move();
      await wait(1000);
      expect(sounds()).toEqual(["tick"]);
      socket.answers["game:pass"] = "later";
      await move();
      await wait(5000);
      expect(sounds()).toEqual([]);
    });
  });

  it("the button turns the sound off, says so, and is remembered", async () => {
    const { next } = await open(lan);
    expect(button("Sound").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("Sound"));
    expect(button("Sound").getAttribute("aria-pressed")).toBe("false");
    await next(viewOf({ whoseTurn: 2, table: table("4H") }));
    expect(sounds()).toEqual([]);
    expect(localStorage.getItem("tienlen.sound")).toBe("off");
  });
});

describe("the end of a game", () => {
  const results = () => document.querySelector(".results");
  const main = () => document.querySelector<HTMLElement>(".game-screen");

  it("keeps the table for a second, then gives the results the focus, once", async () => {
    const { next } = await open(viewOf({ hand: cards("9H") }));
    const felt = document.querySelector(".felt");
    await next(over());
    expect(sounds()).toEqual(["play"]);
    expect(results()).toBeNull();
    // The same table, not a new one. Nothing on it can be used or read out.
    expect(document.querySelector(".felt")).toBe(felt);
    expect(main()!.hasAttribute("inert")).toBe(true);
    await wait(900);
    expect(results()).toBeNull();
    await wait(150);
    expect(main()).toBeNull();
    expect(sounds()).toEqual(["win"]);
    const region = screen.getByRole("region", { name: "Game Over" });
    expect(document.activeElement).toBe(region);
    expect(region.getAttribute("aria-describedby")).toBe("result-message");
    button("Rules").focus();
    await next(over({ disconnected: [1] }));
    expect(document.activeElement).toBe(button("Rules"));
    expect(sounds()).toEqual([]);
  });

  it("a tap or a key skips the wait", async () => {
    const { next } = await open(viewOf());
    await next(over());
    fireEvent.pointerDown(document.body);
    expect(results()).toBeNull();
    fireEvent.click(document.body);
    expect(results()).not.toBeNull();
    await next(viewOf({ gameId: "room:2" }));
    await next(over({ gameId: "room:2" }));
    expect(results()).toBeNull();
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(results()).not.toBeNull();
  });

  it("a new game or a closed room does not wait", async () => {
    const { socket, next } = await open(viewOf());
    await next(over());
    await next(viewOf({ gameId: "room:2" }));
    expect(main()!.hasAttribute("inert")).toBe(false);
    await next(over({ gameId: "room:2" }));
    act(() => socket.fire("room:closed"));
    expect(button("Create Room")).toBeTruthy();
  });

  it("shows the results at once after a load, a reconnect, or when a player left", async () => {
    const { socket, next } = await open(over());
    expect(results()).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
    expect(sounds()).toEqual([]);
    await next(viewOf({ gameId: "room:2" }));
    act(() => socket.dropNow());
    act(() => socket.connectNow());
    await next(over({ gameId: "room:2" }));
    expect(results()).not.toBeNull();
    await next(viewOf({ gameId: "room:3" }));
    sounds();
    const players = [player(0), ...[1, 2, 3].map((s) => player(s, { left: true, cardCount: 0 }))];
    await next(over({ gameId: "room:3", table: null, players }));
    expect(results()).not.toBeNull();
    expect(sounds()).toEqual(["win"]);
  });

  it("a game won inside a match has the sound, but no confetti", async () => {
    const { next } = await open(viewOf());
    const match = { target: 10, points: [3, 2], lastGame: [3, 2], winner: null } as const;
    await next(over({ match }));
    tap();
    expect(sounds()).toEqual(["play", "win"]);
    expect(document.querySelector(".confetti")).toBeNull();
  });
});

describe("cards that move", () => {
  let animations: {
    element: Element;
    options: KeyframeAnimationOptions;
    cancel: ReturnType<typeof vi.fn>;
    onfinish: (() => void) | null;
  }[];
  /** How "The table is empty" comes in; undefined when it is just there. */
  const textFade = () => animations.find((a) => a.element.matches(".table-empty"));
  let reduced = false;
  const layer = () => document.querySelector(".flights")!;
  const flying = () => layer().querySelectorAll(".flight").length;
  beforeEach(() => {
    animations = [];
    reduced = false;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: reduced && query.includes("reduced-motion"),
    }));
    Element.prototype.animate = function (_, options) {
      const animation = {
        element: this,
        options: options as KeyframeAnimationOptions,
        cancel: vi.fn(),
        onfinish: null,
      };
      animations.push(animation);
      return animation as unknown as Animation;
    };
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).animate;
  });

  it("the deal flies above a table that is already complete, and only once", async () => {
    const { next } = await open(lobby);
    await next(viewOf());
    await wait(20);
    expect(flying()).toBe(52);
    expect(layer().getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelectorAll(".hand .hand-card")).toHaveLength(13);
    tap();
    expect(flying()).toBe(0);
    expect(animations.every((a) => a.cancel.mock.calls.length > 0)).toBe(true);
  });

  it("the text on the empty table fades in after the last card of the deal", async () => {
    const { next } = await open(lobby);
    await next(viewOf());
    await wait(20);
    expect(textFade()!.options).toMatchObject({ delay: 1290, fill: "backwards" });
    // It is there for screen readers all the time.
    expect(screen.getByText(/^The table is empty/)).toBeTruthy();
    await wait(1400);
    expect(textFade()!.cancel).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(textFade()!.cancel).not.toHaveBeenCalled();
  });

  it("a tap that ends the deal shows the text at once", async () => {
    const { next } = await open(lobby);
    await next(viewOf());
    await wait(500);
    tap();
    expect(textFade()!.cancel).toHaveBeenCalled();
    // And the next deal hides it again.
    await next(over());
    tap();
    animations = [];
    await next(viewOf({ gameId: "room:2" }));
    await wait(20);
    expect(textFade()!.cancel).not.toHaveBeenCalled();
    tap();
    expect(textFade()!.cancel).toHaveBeenCalled();
  });

  it("the text waits for a cleared table too, but not with reduced motion", async () => {
    const before = viewOf({ whoseTurn: 1, table: table("9H", 2) });
    const { next } = await open(before);
    await next(viewOf({ whoseTurn: 2 }));
    await wait(20);
    expect(textFade()!.options.delay).toBe(520);
    reduced = true;
    await next(before);
    await wait(20);
    animations = [];
    await next(viewOf({ whoseTurn: 2 }));
    await wait(20);
    expect(animations.length).toBeGreaterThan(0);
    expect(textFade()).toBeUndefined();
    await next(over());
    tap();
    await next(viewOf({ gameId: "room:2" }));
    await wait(20);
    expect(textFade()).toBeUndefined();
  });

  it("a load in the middle of the first move does not deal again", async () => {
    await open(viewOf());
    await wait(20);
    expect(flying()).toBe(0);
  });

  it("a new play removes the cards of a cleared table; a pass removes nothing", async () => {
    const before = viewOf({ whoseTurn: 1, table: table("9H 9D", 2), round: [cards("4S 4C")] });
    const { next } = await open(before);
    await next(viewOf({ whoseTurn: 2 }));
    await wait(20);
    expect(flying()).toBe(4);
    await next(viewOf({ whoseTurn: 3, table: table("JH", 2) }));
    expect(flying()).toBe(0);
    await wait(20);
    expect(flying()).toBe(1);
    await next(viewOf({ whoseTurn: 0, table: table("JH", 2), passed: [3] }));
    expect(flying()).toBe(1);
  });

  it("a chop has its ring, sparks and a big word that screen readers do not hear", async () => {
    const { next } = await open(viewOf({ whoseTurn: 1, table: table("2H", 0) }));
    await next(viewOf({ whoseTurn: 2, table: table("5S 5C 5D 5H", 1, true) }));
    await wait(20);
    expect(layer().querySelector(".chop-word")!.textContent).toBe("Chop!");
    expect(layer().querySelectorAll(".chop-ring")).toHaveLength(1);
    expect(flying()).toBe(5);
  });

  it("nothing flies with reduced motion, but the sounds stay", async () => {
    reduced = true;
    const { next } = await open(viewOf({ whoseTurn: 1, table: table("2H", 0) }));
    await next(viewOf({ whoseTurn: 2, table: table("5S 5C 5D 5H", 1, true) }));
    await wait(20);
    expect(layer().children).toHaveLength(0);
    expect(animations.length).toBeGreaterThan(0);
    expect(sounds()).toEqual(["chop"]);
  });

  describe("dealt in after waiting", () => {
    const results = waitingViewOf({ phase: "finished" });

    it("the cards fly and sound as for everyone else, then it is my turn", async () => {
      const { next } = await open(results);
      expect(sounds()).toEqual([]);
      await next(viewOf());
      expect(sounds()).toEqual(["deal x13"]);
      await wait(20);
      expect(flying()).toBe(52);
      await wait(1400);
      expect(sounds()).toEqual(["turn later"]);
      // Every later view is compared as usual.
      await next(viewOf({ whoseTurn: 1, table: table("3S", 0) }));
      expect(sounds()).toEqual(["play"]);
    });

    it("only the deal when someone else leads, once, also if another view follows at once", async () => {
      const { next } = await open(waitingViewOf());
      await next(lan, { ...lan, disconnected: [2] });
      await next({ ...lan, disconnected: [] });
      await wait(1400);
      expect(sounds()).toEqual(["deal x13"]);
    });

    it("shows the newest state without the deal if the first play was already made", async () => {
      const { next } = await open(results);
      const players = [player(0), player(1, { cardCount: 12 }), player(2), player(3)];
      await next(viewOf({ players, table: table("3S") }));
      await wait(20);
      expect(flying()).toBe(0);
      await wait(1400);
      expect(sounds()).toEqual([]);
    });

    it("nothing after a connection that was lost while the game started", async () => {
      const { socket, next } = await open(results);
      act(() => socket.dropNow());
      act(() => socket.connectNow());
      await next(viewOf());
      await wait(1400);
      expect(flying()).toBe(0);
      expect(sounds()).toEqual([]);
    });

    it("the deal after a connection that came back before the game started", async () => {
      const { socket, next } = await open(results);
      act(() => socket.dropNow());
      act(() => socket.connectNow());
      act(() => socket.fire("waiting", results));
      await next(lan);
      expect(sounds()).toEqual(["deal x13"]);
    });

    it("a reload during the deal does not deal again", async () => {
      const { next } = await open(results);
      await next(viewOf());
      await wait(300);
      cleanup();
      sounds();
      await open(viewOf());
      await wait(1400);
      expect(flying()).toBe(0);
      expect(sounds()).toEqual([]);
    });
  });
});

it("practice deals each game, holds the last play and then shows the results", async () => {
  localStorage.clear();
  render(
    <I18nProvider initial="en">
      <SoundProvider>
        <Stage connection={null} toast={null}>
          <Practice onHome={vi.fn()} rand={seededRandomInt(4)} />
        </Stage>
      </SoundProvider>
    </I18nProvider>,
  );
  tap();
  act(() => FakeAudioContext.made[0]!.run());
  const all: string[] = [];
  const ended = () => document.querySelector(".game-screen[inert]") !== null;
  const press = (n: number) =>
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>(".buttons button")[n]!);
  for (let i = 0; !ended(); i++) {
    if (i > 1000) throw new Error("did not finish");
    const [hint, , play] = document.querySelectorAll<HTMLButtonElement>(".buttons button");
    if (!hint || hint.disabled) await wait(300);
    else {
      press(0);
      document.querySelectorAll("[data-hinted]").forEach((c) => fireEvent.click(c));
      press(play!.disabled ? 1 : 2);
      await wait(0);
    }
    all.push(...sounds());
  }
  expect(all).toContain("clear");
  expect(all).not.toContain("win");
  await wait(1000);
  const place = [...document.querySelectorAll(".podium-row")].findIndex((r) =>
    r.hasAttribute("data-me"),
  );
  expect(sounds()).toEqual(place === 0 ? ["win"] : []);
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Game Over" }));
  fireEvent.click(button("Play Again"));
  await wait(0);
  expect(sounds()).toEqual(["deal x13"]);
});
