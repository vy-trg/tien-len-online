import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { card } from "@tien-len/rules";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Lang } from "../i18n";
import { I18nProvider } from "../i18nContext";
import { createStore } from "../net/store";
import type { StateView } from "../protocol";
import { FakeSocket } from "../testing/fakeSocket";
import { Lobby } from "./Lobby";
import { Practice } from "./Practice";
import { Results } from "./Results";
import { Table } from "./Table";

const view = (over: Partial<StateView> = {}): StateView => ({
  phase: "playing",
  gameId: "room:1",
  seat: 0,
  host: 0,
  players: ["Me", "An", "Binh"].map((name, seat) => ({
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
  turnSeconds: 30,
  clock: { remainingMs: 30_000, totalMs: 30_000 },
  pause: null,
  myAuto: null,
  waiting: [],
  match: null,
  turn: null,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

function table(
  first: StateView,
  { lang = "en" as Lang, stale = false, error = null as string | null } = {},
) {
  const pause = vi.fn();
  const resume = vi.fn();
  const ui = (v: StateView, clockFrom: number | null) => (
    <I18nProvider initial={lang}>
      <Table
        view={v}
        clockFrom={clockFrom}
        error={error}
        play={async () => true}
        pass={vi.fn()}
        pause={pause}
        resume={resume}
      />
    </I18nProvider>
  );
  const { rerender, container } = render(ui(first, stale ? null : Date.now()));
  return {
    container,
    pause,
    resume,
    next: (v: StateView) => rerender(ui(v, Date.now())),
  };
}
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const clock = () => screen.queryByRole("timer");
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const count = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll('[role="status"]')].filter((e) => e.textContent === text).length;

describe("the countdown", () => {
  it("counts down in the ring around me on my turn, from when the state arrived", () => {
    table(view());
    expect(clock()!.closest(".me")).not.toBeNull();
    expect(clock()!.textContent).toBe("30");
    wait(12_000);
    expect(clock()!.textContent).toBe("18");
    wait(60_000);
    expect(clock()!.textContent).toBe("0");
  });

  it("is on the opponent whose turn it is", () => {
    table(view({ whoseTurn: 1 }));
    expect(clock()!.closest(".opponent")!.textContent).toContain("An");
  });

  it("marks the last 10 seconds with an icon, not only a colour", () => {
    table(view());
    wait(19_900);
    expect(clock()!.dataset.urgent).toBeUndefined();
    wait(400);
    expect(clock()!.dataset.urgent).toBe("true");
    expect(clock()!.querySelector("svg")).not.toBeNull();
  });

  it("empties the ring as time runs out", () => {
    const { container } = table(view());
    const ring = () => container.querySelector<SVGElement>(".me .ring-time")!.style;
    expect(Number(ring().strokeDashoffset)).toBeCloseTo(0);
    wait(12_000);
    expect(Number(ring().strokeDashoffset)).toBeCloseTo(0.4);
  });

  it("is a full ring without a number when the turn has no time", () => {
    const { container } = table(view({ whoseTurn: 1, clock: null, turnSeconds: null }));
    expect(clock()).toBeNull();
    const rings = [...container.querySelectorAll(".ring-time")];
    expect(rings).toHaveLength(1);
    expect(rings[0]!.closest(".opponent")!.textContent).toContain("An");
  });

  it("is not shown while the state may be out of date", () => {
    table(view(), { stale: true });
    expect(clock()).toBeNull();
  });

  it("is said once at 10 seconds, only on my own turn", () => {
    const { container, next } = table(view());
    wait(19_999);
    expect(count(container, "Seconds left: 10")).toBe(0);
    wait(1);
    expect(count(container, "Seconds left: 10")).toBe(1);
    // A fresh state in the same turn, such as after a pause, says nothing new.
    next(view({ clock: { remainingMs: 10_000, totalMs: 30_000 } }));
    expect(count(container, "Seconds left: 10")).toBe(1);
    next(view({ whoseTurn: 1 }));
    wait(25_000);
    expect(count(container, "Seconds left: 10")).toBe(0);
  });

  it("is said and shown in the open rules sheet", () => {
    table(view());
    fireEvent.click(button("Rules"));
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.getByRole("timer").textContent).toBe("30");
    wait(20_000);
    expect(sheet.getAllByRole("status").some((e) => e.textContent === "Seconds left: 10")).toBe(
      true,
    );
  });
});

describe("an automatic play", () => {
  it.each([
    ["en", null, "Time ran out: passed"],
    ["vi", null, "Hết giờ, đã tự bỏ lượt"],
    ["en", [card("3S")], "Time ran out: played 3♠"],
    ["vi", [card("3S")], "Hết giờ, đã tự đánh 3♠"],
  ] as const)("says what was done for me (%s, %j)", (lang, cards, text) => {
    const { container } = table(view({ whoseTurn: 1, myAuto: { cards, count: 1 } }), { lang });
    expect(container.querySelector(".selection")!.textContent!.replace("\ufe0e", "")).toBe(text);
  });

  it("keeps the selected cards that are still in the hand; the next tap shows the hint again", () => {
    const { container, next } = table(view());
    fireEvent.click(screen.getByRole("button", { name: "9 of hearts" }));
    fireEvent.click(screen.getByRole("button", { name: "3 of spades" }));
    next(view({ hand: [card("9H")], whoseTurn: 1, myAuto: { cards: [card("3S")], count: 1 } }));
    expect(button("9 of hearts").getAttribute("aria-pressed")).toBe("true");
    const hint = container.querySelector(".selection")!;
    expect(hint.textContent).toContain("Time ran out");
    fireEvent.click(button("9 of hearts"));
    expect(hint.textContent).not.toContain("Time ran out");
    next(view({ hand: [card("9H")], whoseTurn: 1, myAuto: { cards: null, count: 2 } }));
    expect(hint.textContent).toBe("Time ran out: passed");
  });

  it("is shown even if an older error was still there", () => {
    const { container, next } = table(view(), { error: "PAUSE_LIMIT" });
    expect(screen.getByRole("alert")).toBeTruthy();
    next(view({ whoseTurn: 1, myAuto: { cards: null, count: 1 } }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.querySelector(".selection")!.textContent).toBe("Time ran out: passed");
  });

  it("is told to the others, whatever screen comes next", () => {
    const socket = new FakeSocket();
    localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
    const store = createStore(socket);
    render(<App store={store} bannerDelayMs={0} />);
    act(() => {
      socket.connectNow();
      socket.fire("state", view());
      socket.fire("turn:auto", { seat: 1, cards: null });
    });
    expect(screen.getByText("An ran out of time: passed")).toBeTruthy();
    act(() => socket.fire("turn:auto", { seat: 0, cards: null }));
    expect(document.querySelector(".toast")).toBeNull();
    act(() => socket.fire("state", view({ phase: "finished", finishOrder: [0, 1, 2], hand: [] })));
    expect(screen.getByText("Time ran out: passed")).toBeTruthy();
    localStorage.clear();
  });
});

describe("when someone leaves during the game", () => {
  it.each([
    ["en", "Lan left."],
    ["vi", "Lan đã rời phòng."],
  ] as const)("the others are told for a moment (%s)", (lang, text) => {
    vi.useFakeTimers();
    localStorage.setItem("tienlen.lang", lang);
    localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
    const socket = new FakeSocket();
    render(<App store={createStore(socket)} bannerDelayMs={0} />);
    act(() => {
      socket.connectNow();
      socket.fire("state", view());
      socket.fire("turn:auto", { seat: 1, cards: null });
      socket.fire("player:left", { name: "Lan" });
    });
    expect(document.querySelectorAll(".toast")).toHaveLength(1);
    expect(screen.getByText(text)).toBeTruthy();
    act(() => void vi.advanceTimersByTime(5000));
    expect(document.querySelector(".toast")).toBeNull();
    vi.useRealTimers();
  });
});

describe("pause", () => {
  it.each([
    ["en", "Pause", "Rules"],
    ["vi", "Tạm dừng", "Luật chơi"],
  ] as const)(
    "can be started from the top bar and from the rules sheet (%s)",
    (lang, name, rules) => {
      const { pause } = table(view({ whoseTurn: 1 }), { lang });
      fireEvent.click(button(name));
      fireEvent.click(button(rules));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
      expect(pause).toHaveBeenCalledTimes(2);
    },
  );

  it("shows the others who paused and for how long; they can select but not play", () => {
    const paused = view({ pause: { seat: 1, remainingMs: 272_000 } });
    const { container, pause } = table(paused);
    // In the place of the hint, not over the cards on the table.
    const note = screen.getByText("Paused by An");
    expect(note.closest(".message")).not.toBeNull();
    expect(note.getAttribute("role")).toBe("status");
    expect(note.closest(".sr-only")).toBeNull();
    expect(container.querySelector<HTMLElement>(".selection")!.hidden).toBe(true);
    expect(container.querySelector(".pause-time")!.textContent).toBe("Resumes in 4:32");
    wait(3000);
    expect(container.querySelector(".pause-time")!.textContent).toBe("Resumes in 4:29");
    fireEvent.click(button("9 of hearts"));
    expect(button("9 of hearts").getAttribute("aria-pressed")).toBe("true");
    expect(button("Play").disabled).toBe(true);
    expect(button("Pass").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    fireEvent.click(button("Pause"));
    expect(pause).not.toHaveBeenCalled();
  });

  it("the turn's time stands still", () => {
    table(
      view({
        whoseTurn: 1,
        clock: { remainingMs: 18_000, totalMs: 30_000 },
        pause: { seat: 2, remainingMs: 300_000 },
      }),
    );
    wait(9000);
    expect(clock()!.textContent).toBe("18");
  });

  it("gives the player who paused a Resume button, on the table and in the sheet", () => {
    const { resume } = table(view({ pause: { seat: 0, remainingMs: 300_000 } }));
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    fireEvent.click(button("Resume"));
    fireEvent.click(button("Rules"));
    const sheet = within(screen.getByRole("dialog"));
    fireEvent.click(sheet.getByRole("button", { name: "Resume" }));
    expect(resume).toHaveBeenCalledTimes(2);
    fireEvent.click(button("Close"));
    expect(resume).toHaveBeenCalledTimes(2);
  });

  it("explains the limit, also in the sheet", () => {
    table(view(), { error: "PAUSE_LIMIT" });
    const text = "You have used all 3 of your pauses for this game.";
    expect(screen.getAllByText(text)).toHaveLength(1);
    fireEvent.click(button("Rules"));
    expect(within(screen.getByRole("dialog")).getByText(text)).toBeTruthy();
  });

  it("keeps keyboard focus in the sheet when Resume disappears", () => {
    const { next } = table(view({ pause: { seat: 0, remainingMs: 300_000 } }));
    fireEvent.click(button("Rules"));
    const dialog = screen.getByRole("dialog");
    within(dialog).getByRole("button", { name: "Resume" }).focus();
    next(view());
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("is off for a player without cards", () => {
    const { pause } = table(view({ finishOrder: [0], hand: [], whoseTurn: 1 }));
    fireEvent.click(button("Pause"));
    expect(button("Pause").getAttribute("aria-disabled")).toBe("true");
    expect(pause).not.toHaveBeenCalled();
  });

  it("works without a turn timer", () => {
    const { pause } = table(view({ turnSeconds: null, clock: null }));
    expect(clock()).toBeNull();
    fireEvent.click(button("Pause"));
    expect(pause).toHaveBeenCalled();
  });

  it("practice has neither", () => {
    render(
      <I18nProvider initial="en">
        <Practice onHome={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    fireEvent.click(button("Rules"));
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(clock()).toBeNull();
  });
});

describe("the timer setting", () => {
  const screens = {
    lobby: (v: StateView, setTimer: () => void) => (
      <Lobby
        view={v}
        code="ABCDE"
        error={null}
        addBot={vi.fn()}
        start={vi.fn()}
        leave={vi.fn()}
        setTimer={setTimer}
        setMatch={vi.fn()}
      />
    ),
    results: (v: StateView, setTimer: () => void) => (
      <Results
        view={v}
        error={null}
        again={vi.fn()}
        code="ABCDE"
        pickBot={vi.fn()}
        addBot={vi.fn()}
        leave={vi.fn()}
        setTimer={setTimer}
        setMatch={vi.fn()}
      />
    ),
  };

  it.each(["lobby", "results"] as const)(
    "the host chooses it and the others see it (%s)",
    (where) => {
      const setTimer = vi.fn();
      const over: Partial<StateView> = {
        phase: where === "lobby" ? "lobby" : "finished",
        finishOrder: [0, 1, 2],
      };
      const { unmount } = render(
        <I18nProvider initial="en">{screens[where](view(over), setTimer)}</I18nProvider>,
      );
      const group = within(screen.getByRole("group", { name: "Time per turn" }));
      expect(group.getByRole("button", { name: "30 s" }).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(group.getByRole("button", { name: "60 s" }));
      fireEvent.click(group.getByRole("button", { name: "Off" }));
      expect(setTimer.mock.calls).toEqual([[60], [null]]);
      unmount();
      render(
        <I18nProvider initial="vi">
          {screens[where](view({ ...over, host: 1, turnSeconds: null }), setTimer)}
        </I18nProvider>,
      );
      expect(screen.queryByRole("group", { name: "Thời gian mỗi lượt" })).toBeNull();
      expect(screen.getByText("Thời gian mỗi lượt: Tắt")).toBeTruthy();
    },
  );
});
