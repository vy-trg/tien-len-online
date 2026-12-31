import { fireEvent, render, screen, within } from "@testing-library/react";
import { card } from "@tien-len/rules";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Lang } from "../i18n";
import { I18nProvider } from "../i18nContext";
import type { PlayerView, StateView } from "../protocol";
import { Lobby } from "./Lobby";
import { Results } from "./Results";
import { Table } from "./Table";

const NAMES = ["An", "Bình", "Chi", "Dũng"];

const player = (seat: number, over: Partial<PlayerView> = {}): PlayerView => ({
  seat,
  name: NAMES[seat]!,
  cardCount: 0,
  bot: false,
  difficulty: null,
  left: false,
  score: 0,
  ...over,
});

const view = (over: Partial<StateView> = {}): StateView => ({
  phase: "finished",
  gameId: "room:1",
  seat: 0,
  host: 0,
  players: [0, 1, 2].map((seat) => player(seat)),
  hand: [],
  table: null,
  round: [],
  whoseTurn: null,
  passed: [],
  disconnected: [],
  finishOrder: [1, 0, 2],
  requiredCard: null,
  myStats: null,
  turnSeconds: null,
  clock: null,
  pause: null,
  myAuto: null,
  waiting: [],
  turn: null,
  match: { target: 10, points: [5, 8, 0], lastGame: [2, 3, 0], winner: null },
  ...over,
});
const on = { target: 10, points: null, lastGame: null, winner: null } as const;

const show = (ui: ReactElement, lang: Lang = "en") =>
  render(<I18nProvider initial={lang}>{ui}</I18nProvider>);
const results = (v: StateView, lang?: Lang) => {
  const setMatch = vi.fn();
  const shown = show(
    <Results
      view={v}
      error={null}
      again={vi.fn()}
      code="ABCDE"
      pickBot={vi.fn()}
      leave={vi.fn()}
      addBot={vi.fn()}
      setTimer={vi.fn()}
      setMatch={setMatch}
    />,
    lang,
  );
  return { ...shown, setMatch };
};
const lobby = (v: StateView, lang?: Lang) => {
  const setMatch = vi.fn();
  const shown = show(
    <Lobby
      view={v}
      code="ABCDE"
      error={null}
      addBot={vi.fn()}
      start={vi.fn()}
      leave={vi.fn()}
      setTimer={vi.fn()}
      setMatch={setMatch}
    />,
    lang,
  );
  return { ...shown, setMatch };
};
const rows = (name: string) =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));
const confetti = () => document.querySelector(".confetti");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("a match with players who left", () => {
  const left = (...seats: number[]) =>
    [0, 1, 2].map((seat) => player(seat, { left: seats.includes(seat) }));

  it("ranks those who stayed and gives no place to who left during the game", () => {
    const match = { target: 10, points: [11, 12, 4], lastGame: [2, 3, 0], winner: 0, gone: [1] };
    results(view({ players: left(1), match } as Partial<StateView>));
    expect(rows("Final standings").slice(1)).toEqual([
      ["1st", "An", "+2", "11"],
      ["2nd", "Chi", "0", "4"],
      ["–", "Bình", "+3", "12"],
    ]);
  });

  it("does not call one player tied, and shows no points to go for who left", () => {
    const match = { target: 10, points: [6, 12, 4], lastGame: [2, 3, 0], winner: null, gone: [1] };
    results(view({ players: left(1), match } as Partial<StateView>));
    expect(screen.queryByText(/tied at the top/)).toBeNull();
    expect(rows("Match to 10 points").slice(1)).toEqual([
      ["An", "+2", "6", "4"],
      ["Chi", "0", "4", "6"],
      ["Bình", "+3", "12", "–"],
    ]);
  });

  it("keeps the standings when someone leaves afterwards, and leaves out a new bot", () => {
    const match = { target: 10, points: [8, 12, 4], lastGame: [2, 3, 0], winner: 1 };
    const players = [...left(1), player(3, { name: "Bot 1", bot: true })];
    results(view({ players, match } as Partial<StateView>));
    expect(rows("Final standings").slice(1)).toEqual([
      ["1st", "Bình", "+3", "12"],
      ["2nd", "An", "+2", "8"],
      ["3rd", "Chi", "0", "4"],
    ]);
  });
});

describe("the Play to setting", () => {
  it.each([
    ["lobby", lobby],
    ["results", results],
  ] as const)("the host chooses it and the others see it (%s)", (where, open) => {
    const phase = where === "lobby" ? "lobby" : "finished";
    const { unmount, setMatch } = open(view({ phase, match: null }));
    const group = within(screen.getByRole("group", { name: "Play to" }));
    expect(group.getByRole("button", { name: "No limit" }).ariaPressed).toBe("true");
    fireEvent.click(group.getByRole("button", { name: "10 points" }));
    expect(setMatch).toHaveBeenCalledWith(10);
    unmount();

    open(view({ phase, match: on, host: 1 }), "vi");
    expect(screen.queryByRole("group", { name: "Chơi tới" })).toBeNull();
    expect(screen.getByText("Chơi tới: 10 điểm")).toBeTruthy();
  });

  it("switches off at once while there are no points to lose", () => {
    const { setMatch } = lobby(view({ phase: "lobby", match: on }));
    press("No limit");
    expect(setMatch).toHaveBeenCalledWith(null);
  });

  it("asks first when points would be lost", () => {
    const { setMatch } = results(view());
    press("No limit");
    expect(setMatch).not.toHaveBeenCalled();
    expect(within(screen.getByRole("dialog")).getByText(/points will be lost/)).toBeTruthy();
    press("Keep playing");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(setMatch).not.toHaveBeenCalled();
    press("No limit");
    press("End match");
    expect(setMatch.mock.calls).toEqual([[null]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Results during a match", () => {
  it("shows the points of this game, the total and what is missing, without the room scores", () => {
    results(view());
    expect(rows("Match to 10 points")).toEqual([
      ["Player", "This game", "Total", "To go"],
      ["Bình", "+3", "8", "2"],
      ["An", "+2", "5", "5"],
      ["Chi", "0", "0", "10"],
    ]);
    expect(screen.queryByText("Room scoreboard")).toBeNull();
    expect(screen.getByRole("button", { name: "Play Again" })).toBeTruthy();
  });

  it("shows totals below 0", () => {
    results(
      view({ match: { target: 10, points: [-2, 8, 0], lastGame: [-4, 3, 0], winner: null } }),
    );
    expect(rows("Match to 10 points").at(-1)).toEqual(["An", "−4", "−2", "12"]);
  });

  it("congratulates the winner of one game, without confetti", () => {
    results(view({ seat: 1 }));
    expect(screen.getByText("You won this game!")).toBeTruthy();
    expect(confetti()).toBeNull();
  });

  it("says why there is another game after a tie", () => {
    const match = { target: 10, points: [10, 10, 4], lastGame: [2, 3, 0], winner: null } as const;
    const { unmount } = results(view({ match }));
    expect(
      screen.getByText("An and Bình are tied at the top with 10 points, so you play another game."),
    ).toBeTruthy();
    unmount();
    results(view({ match }), "vi");
    expect(
      screen.getByText("An và Bình đang bằng nhau ở 10 điểm nên cả bàn chơi thêm một ván."),
    ).toBeTruthy();
  });

  it("says nothing about a tie below 10 points", () => {
    results(view({ match: { target: 10, points: [5, 5, 2], lastGame: [2, 3, 0], winner: null } }));
    expect(screen.queryByText(/tied/)).toBeNull();
  });

  it("is the usual screen when the match was only just switched on", () => {
    results(view({ seat: 1, match: on }));
    expect(screen.getByText("Room scoreboard")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(confetti()).toBeTruthy();
  });
});

describe("Results when the match is over", () => {
  const over = (more: Partial<StateView> = {}) =>
    view({
      gameId: "room:9",
      match: { target: 10, points: [11, 7, 7], lastGame: [2, 3, 0], winner: 0 },
      ...more,
    });

  it("celebrates the winner of the match and shows the final standings", () => {
    results(over());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Match over");
    expect(screen.getByText("You won the match!")).toBeTruthy();
    expect(confetti()).toBeTruthy();
    expect(rows("Final standings")).toEqual([
      ["Place", "Player", "This game", "Total"],
      ["1st", "An", "+2", "11"],
      ["2nd", "Bình", "+3", "7"],
      ["2nd", "Chi", "0", "7"],
    ]);
    expect(screen.getByRole("button", { name: "New match" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play Again" })).toBeNull();
  });

  it("names the winner to the others; who won only the last game gets no confetti", () => {
    results(over({ seat: 1 }));
    expect(screen.getByText("An won the match!")).toBeTruthy();
    expect(screen.getByText("You won the last game!")).toBeTruthy();
    expect(confetti()).toBeNull();
    expect(screen.getByText("Waiting for the host to start a new match…")).toBeTruthy();
  });

  it("names a bot that won, in Vietnamese", () => {
    const players = [
      player(0, { name: "Bot 1", bot: true, difficulty: "hard" }),
      player(1),
      player(2),
    ];
    results(over({ seat: 2, players, host: 2 }), "vi");
    expect(screen.getByText("Bot 1 thắng cả trận!")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Trận mới" })).toBeTruthy();
  });
});

describe("points on the table", () => {
  const table = (match: StateView["match"]) =>
    show(
      <Table
        view={view({
          phase: "playing",
          players: [0, 1, 2].map((seat) => player(seat, { cardCount: 5 })),
          hand: [card("3S")],
          whoseTurn: 0,
          finishOrder: [],
          match,
        })}
        error={null}
        play={vi.fn(async () => true)}
        pass={vi.fn()}
      />,
    );

  it("are next to every name during a match", () => {
    table({ target: 10, points: [5, 8, 0], lastGame: null, winner: null });
    const points = [...document.querySelectorAll(".match-points")];
    expect(points.map((p) => p.parentElement?.textContent)).toEqual(["Bình8", "Chi0", "An5"]);
    expect(points.map((p) => p.getAttribute("aria-label"))).toEqual([
      "8 points",
      "0 points",
      "5 points",
    ]);
  });

  it("are not there without a limit", () => {
    table(null);
    expect(document.querySelector(".match-points")).toBeNull();
  });
});
