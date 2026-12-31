import { fireEvent, render, screen, within } from "@testing-library/react";
import { card } from "@tien-len/rules";
import { describe, expect, it, vi } from "vitest";
import type { Lang } from "../i18n";
import { I18nProvider } from "../i18nContext";
import type { PlayerView, StateView } from "../protocol";
import { Lobby } from "../screens/Lobby";
import { Results } from "../screens/Results";
import { Table } from "../screens/Table";

const player = (seat: number, cardCount = 13): PlayerView => ({
  seat,
  name: `P${seat}`,
  cardCount,
  bot: false,
  difficulty: null,
  left: false,
  score: 0,
});

const view = (over: Partial<StateView> = {}): StateView => ({
  phase: "playing",
  gameId: "room:1",
  seat: 0,
  host: 0,
  players: [player(0), player(1), player(2)],
  hand: [card("9H"), card("3S")],
  table: null,
  round: [],
  whoseTurn: 1,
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

/** The table, with a way to send it the next state like the server would. */
function table(first: StateView, lang: Lang = "en") {
  const ui = (v: StateView) => (
    <I18nProvider initial={lang}>
      <Table view={v} error={null} play={async () => true} pass={vi.fn()} />
    </I18nProvider>
  );
  const { rerender, container } = render(ui(first));
  return { container, next: (v: StateView) => rerender(ui(v)) };
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const sheet = () => within(screen.getByRole("dialog"));

describe("quick rules sheet", () => {
  it.each([
    ["en", "Rules", "Close"],
    ["vi", "Luật chơi", "Đóng"],
  ] as const)("opens from the ? button with all six parts (%s)", (lang, name, close) => {
    table(view(), lang);
    const opener = screen.getByRole("button", { name });
    expect(opener.textContent).toBe("?");
    fireEvent.click(opener);
    expect(screen.getByRole("dialog", { name })).toBeTruthy();
    expect(sheet().getAllByRole("heading", { level: 3 })).toHaveLength(6);
    expect(sheet().getAllByRole("rowheader")).toHaveLength(4);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: close }));
    press(close);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes with Escape and with the backdrop", () => {
    const { container } = table(view());
    press("Rules");
    fireEvent.keyDown(screen.getByRole("button", { name: "Close" }), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    press("Rules");
    fireEvent.click(container.querySelector(".backdrop")!);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps Tab inside, with the scrolling text as the last stop", () => {
    table(view());
    press("Rules");
    const close = screen.getByRole("button", { name: "Close" });
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    const last = document.activeElement as HTMLElement;
    expect(last.classList.contains("sheet-body")).toBe(true);
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(close);
  });

  it.each([
    ["en", "Rules", "P1's turn", "Your turn", "Back to the game"],
    ["vi", "Luật chơi", "Lượt của P1", "Đến lượt bạn", "Quay lại ván"],
  ] as const)(
    "says whose turn it is and calls me back on mine (%s)",
    (lang, name, theirs, mine, back) => {
      const { next } = table(view(), lang);
      press(name);
      const status = sheet().getByText(theirs);
      expect(status.getAttribute("role")).toBe("status");
      expect(sheet().queryByRole("button", { name: back })).toBeNull();
      const focused = document.activeElement;

      next(view({ whoseTurn: 0 }));
      expect(status.textContent).toBe(mine);
      expect(status.closest("[data-mine]")).toBeTruthy();
      expect(document.activeElement).toBe(focused);
      press(back);
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it("has no turn line in the lobby and the results, but a link to the full rules", () => {
    const onFullRules = vi.fn();
    const lobby = render(
      <I18nProvider initial="en">
        <Lobby
          setTimer={vi.fn()}
          setMatch={vi.fn()}
          view={view({ phase: "lobby", whoseTurn: null })}
          code="ABCDE"
          error={null}
          addBot={vi.fn()}
          start={vi.fn()}
          leave={vi.fn()}
          onFullRules={onFullRules}
        />
      </I18nProvider>,
    );
    press("Rules");
    expect(sheet().queryByRole("status")).toBeNull();
    press("Read the full rules");
    lobby.unmount();
    render(
      <I18nProvider initial="en">
        <Results
          setTimer={vi.fn()}
          setMatch={vi.fn()}
          view={view({ phase: "finished", whoseTurn: null, finishOrder: [1, 0, 2] })}
          error={null}
          again={vi.fn()}
          code="ABCDE"
          pickBot={vi.fn()}
          addBot={vi.fn()}
          leave={vi.fn()}
          onFullRules={onFullRules}
        />
      </I18nProvider>,
    );
    press("Rules");
    expect(sheet().queryByRole("status")).toBeNull();
    press("Read the full rules");
    expect(onFullRules).toHaveBeenCalledTimes(2);
  });
});

describe("one card left", () => {
  const counts = (one: number, two = 5, over: Partial<StateView> = {}) =>
    view({ players: [player(0), player(1, one), player(2, two)], ...over });
  const low = () => [...document.querySelectorAll(".opponent[data-low]")];
  /** Every live region that says it, visible or not. */
  const said = (text: string) =>
    screen.queryAllByRole("status").filter((s) => s.textContent === text);

  it.each([
    ["en", "1 card left!", "P1 has 1 card left!"],
    ["vi", "Còn 1 lá!", "P1 còn 1 lá!"],
  ] as const)(
    "marks the box with text and an icon and announces it once (%s)",
    (lang, text, spoken) => {
      const { next } = table(counts(2), lang);
      expect(low()).toHaveLength(0);
      next(counts(1));
      expect(low()).toHaveLength(1);
      expect(low()[0]!.textContent).toContain(text);
      expect(low()[0]!.querySelector("svg")).toBeTruthy();
      expect(said(spoken)).toHaveLength(1);
      const region = said(spoken)[0];
      next(counts(1, 4));
      // The same node with the same text: nothing new to read out.
      expect(said(spoken)).toEqual([region]);
    },
  );

  it("clears when they finish", () => {
    const { next } = table(counts(2));
    next(counts(1));
    expect(low()).toHaveLength(1);
    next(counts(0, 5, { finishOrder: [1] }));
    expect(low()).toHaveLength(0);
    expect(said("P1 has 1 card left!")).toHaveLength(0);
  });

  it("announces a second player too, and never my own last card", () => {
    const { next } = table(counts(2, 2));
    next(counts(1, 2));
    next(counts(1, 1));
    expect(low()).toHaveLength(2);
    expect(said("P2 has 1 card left!")).toHaveLength(1);
    next(view({ players: [player(0, 1), player(1, 3), player(2, 3)] }));
    expect(low()).toHaveLength(0);
    expect(screen.queryByText(/P0 has/)).toBeNull();
  });

  it("is announced inside the open sheet, and not again after closing it", () => {
    const { next } = table(counts(2));
    press("Rules");
    next(counts(1));
    expect(sheet().getByText("P1 has 1 card left!")).toBeTruthy();
    expect(said("P1 has 1 card left!")).toHaveLength(1);
    press("Close");
    expect(said("P1 has 1 card left!")).toHaveLength(0);
    expect(low()).toHaveLength(1);
  });

  it("marks but does not announce a player who was already down to one card", () => {
    table(counts(1));
    expect(low()).toHaveLength(1);
    expect(said("P1 has 1 card left!")).toHaveLength(0);
  });
});
