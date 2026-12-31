import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seededRandomInt } from "../../../server/src/game/prng";
import { App } from "../App";
import type { Lang } from "../i18n";
import { I18nProvider } from "../i18nContext";
import { createStore } from "../net/store";
import { FakeSocket } from "../testing/fakeSocket";
import { Practice } from "./Practice";
import { Rules } from "./Rules";
import { Tutorial } from "./Tutorial";
import type { ReactElement } from "react";

const show = (ui: ReactElement, lang: Lang = "en") =>
  render(<I18nProvider initial={lang}>{ui}</I18nProvider>);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const plain = (text: string | null | undefined) => (text ?? "").replaceAll("\uFE0E", "");

describe("Rules", () => {
  it.each(["en", "vi"] as const)(
    "has a heading per section and a caption per example (%s)",
    (lang) => {
      const { container } = show(<Rules onHome={vi.fn()} onTutorial={vi.fn()} />, lang);
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(10);
      expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(6);
      const figures = [...container.querySelectorAll("figure")];
      expect(figures.length).toBe(13);
      for (const f of figures) expect(f.querySelector("figcaption")?.textContent).toBeTruthy();
      const pair = plain(figures[1]?.textContent);
      expect(pair).toBe(lang === "en" ? "Pair: 7♠ 7♥" : "Đôi: 7♠ 7♥");
    },
  );

  it.each([
    ["en", "Quick start", /also called Thirteen.*not the rummy game 3-13/],
    ["vi", "Tóm tắt nhanh", /còn gọi là Thirteen.*không phải.*3-13/],
  ] as const)("starts with a summary of at most 5 lines (%s)", (lang, title, thirteen) => {
    show(<Rules onHome={vi.fn()} onTutorial={vi.fn()} />, lang);
    const first = screen.getAllByRole("heading", { level: 2 })[0]!;
    expect(first.textContent).toBe(title);
    const lines = within(first.closest("section")!).getAllByRole("listitem");
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(5);
    expect(screen.getByText(thirteen)).toBeTruthy();
  });

  it("ends with a way into the tutorial", () => {
    const onTutorial = vi.fn();
    show(<Rules onHome={vi.fn()} onTutorial={onTutorial} />);
    press("Learn with a tutorial");
    expect(onTutorial).toHaveBeenCalled();
  });
});

describe("Tutorial", () => {
  const tutorial = () => show(<Tutorial onHome={vi.fn()} onPractice={vi.fn()} />);

  it("explains a wrong play, keeps Play enabled, then praises the right one", () => {
    tutorial();
    expect((button("Play") as HTMLButtonElement).disabled).toBe(false);
    // The table names the required card, so the hint does not repeat it.
    const felt = () => plain(document.querySelector(".felt")!.textContent);
    expect(felt()).toBe("The table is empty. Lead a play that includes 3♠.");
    expect(screen.getByTestId("live-hint").textContent).toBe("Tap cards to select them");
    press("6 of diamonds");
    // The same live hint as on the real table, before Play is pressed.
    expect(plain(screen.getByTestId("live-hint").textContent)).toBe(
      "6♦ · First play must include 3♠",
    );
    expect(screen.getByRole("alert").textContent).toBe("");
    press("Play");
    expect(screen.getByRole("alert").textContent).toBe(
      "The first play must include the required card.",
    );
    press("6 of diamonds");
    press("3 of spades");
    press("Play");
    expect(screen.getByText(/Good start!/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    press("Next");
    expect(plain(screen.getByTestId("task").textContent)).toContain("Bot 1 played 8♦");
  });

  // Wrong answers by lesson: the cards to tap before Play; null is Pass.
  const WRONG: [lesson: number, answers: (string[] | null)[]][] = [
    [0, [[], ["6D"], ["3S", "6D"], null]],
    [1, [[], ["4C"], ["4C", "8S"], ["8S", "9D", "10C"], null]],
    [2, [[], ["QS"], ["4D", "6S"], ["6S", "6H"]]],
    [3, [[], ["KH"], ["6S", "6D"], ["6S", "6D", "7C", "7H"], null]],
  ];

  it.each(["en", "vi"] as const)("never shows the explanation twice (%s)", (lang) => {
    const words =
      lang === "en" ? { play: "Play", pass: "Pass" } : { play: "Đánh", pass: "Bỏ lượt" };
    for (const [lesson, answers] of WRONG) {
      for (const answer of answers) {
        localStorage.setItem("tienlen.tutorial", String(lesson));
        const { container, unmount } = show(
          <Tutorial onHome={vi.fn()} onPractice={vi.fn()} />,
          lang,
        );
        for (const c of answer ?? []) {
          fireEvent.click(container.querySelector(`.hand-card:has(img[src="/cards/${c}.svg"])`)!);
        }
        const hint = screen.getByTestId("live-hint").textContent ?? "";
        press(answer ? words.play : words.pass);
        const why = screen.getByRole("alert").textContent ?? "";
        const where = `lesson ${lesson + 1}: ${answer}`;
        expect(why, where).not.toBe("");
        expect(container.textContent?.split(why), where).toHaveLength(2);
        // The live hint stays as it was, and none of its parts is in the red box.
        expect(screen.getByTestId("live-hint").textContent, where).toBe(hint);
        for (const part of hint.split(" · ")) expect(why, where).not.toContain(part);
        unmount();
      }
    }
  });

  it("Skip and Back move between lessons and the place is remembered", () => {
    const { unmount } = tutorial();
    expect((button("Back") as HTMLButtonElement).disabled).toBe(true);
    press("Skip");
    press("Skip");
    expect(screen.getByRole("img", { name: "Lesson 3 of 4" })).toBeTruthy();
    press("Back");
    expect(screen.getByRole("img", { name: "Lesson 2 of 4" })).toBeTruthy();
    unmount();
    tutorial();
    expect(screen.getByRole("img", { name: "Lesson 2 of 4" })).toBeTruthy();
  });

  it("offers the practice game after lesson 4", () => {
    localStorage.setItem("tienlen.tutorial", "3");
    const onPractice = vi.fn();
    show(<Tutorial onHome={vi.fn()} onPractice={onPractice} />);
    for (const c of ["6 of spades", "6 of diamonds", "7 of clubs", "7 of hearts"]) press(c);
    for (const c of ["8 of spades", "8 of diamonds"]) press(c);
    press("Play");
    press("Next");
    press("Practice vs 3 easy bots");
    expect(onPractice).toHaveBeenCalled();
    press("Start the lessons again");
    expect(screen.getByRole("img", { name: "Lesson 1 of 4" })).toBeTruthy();
  });
});

describe("Practice", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("plays to the end by following hints, then offers a new game", () => {
    show(<Practice onHome={vi.fn()} rand={seededRandomInt(4)} />);
    let hints = 0;
    for (let i = 0; !screen.queryByText("Game Over"); i++) {
      if (i > 500) throw new Error("did not finish");
      const hint = screen.queryByRole("button", { name: "Hint" }) as HTMLButtonElement | null;
      if (!hint || hint.disabled) {
        act(() => vi.advanceTimersByTime(1000));
        continue;
      }
      fireEvent.click(hint);
      const marked = [...document.querySelectorAll<HTMLElement>("[data-hinted]")];
      if (marked.length === 0) {
        expect(screen.getByText("Nothing in your hand beats this. Pass.")).toBeTruthy();
        press("Pass");
        continue;
      }
      hints++;
      marked.forEach((c) => fireEvent.click(c));
      expect((button("Play") as HTMLButtonElement).disabled).toBe(false);
      press("Play");
      expect(document.querySelector("[data-hinted]")).toBeNull();
    }
    expect(hints).toBeGreaterThan(0);
    expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(4);
    expect(screen.queryByText("Room scoreboard")).toBeNull();
    press("Play Again");
    expect(screen.getByRole("group", { name: "Your hand" })).toBeTruthy();
  });

  it("does not let the player who leads pass", () => {
    show(<Practice onHome={vi.fn()} rand={seededRandomInt(4)} />);
    let [leads, answers] = [0, 0];
    for (let i = 0; !screen.queryByText("Game Over"); i++) {
      if (i > 500) throw new Error("did not finish");
      const hint = screen.queryByRole("button", { name: "Hint" }) as HTMLButtonElement | null;
      if (!hint || hint.disabled) {
        act(() => vi.advanceTimersByTime(1000));
        continue;
      }
      const leading = document.querySelector(".table-empty") !== null;
      if (leading) leads++;
      else answers++;
      expect((button("Pass") as HTMLButtonElement).disabled).toBe(leading);
      fireEvent.click(hint);
      document.querySelectorAll<HTMLElement>("[data-hinted]").forEach((c) => fireEvent.click(c));
      press((button("Play") as HTMLButtonElement).disabled ? "Pass" : "Play");
    }
    expect(Math.min(leads, answers)).toBeGreaterThan(0);
  });

  it("has the quick rules, with the full rules only once the game is over", () => {
    const onFullRules = vi.fn();
    show(<Practice onHome={vi.fn()} onFullRules={onFullRules} rand={seededRandomInt(4)} />);
    press("Rules");
    expect(screen.getByRole("dialog", { name: "Rules" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read the full rules" })).toBeNull();
    press("Close");
    for (let i = 0; !screen.queryByText("Game Over"); i++) {
      if (i > 500) throw new Error("did not finish");
      const hint = screen.queryByRole("button", { name: "Hint" }) as HTMLButtonElement | null;
      if (!hint || hint.disabled) {
        act(() => vi.advanceTimersByTime(1000));
        continue;
      }
      fireEvent.click(hint);
      document.querySelectorAll<HTMLElement>("[data-hinted]").forEach((c) => fireEvent.click(c));
      press((button("Play") as HTMLButtonElement).disabled ? "Pass" : "Play");
    }
    press("Rules");
    press("Read the full rules");
    expect(onFullRules).toHaveBeenCalledOnce();
  });

  it("asks before leaving a game; Stay is the default and keeps the game", () => {
    const onHome = vi.fn();
    show(<Practice onHome={onHome} rand={seededRandomInt(4)} />);
    press("Home");
    const dialog = within(screen.getByRole("dialog", { name: "Leave this practice game?" }));
    expect(dialog.getByText("Your progress in this game will not be saved.")).toBeTruthy();
    const stay = dialog.getByRole("button", { name: "Stay" });
    expect(document.activeElement).toBe(stay);
    fireEvent.click(stay);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onHome).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Your hand" })).toBeTruthy();

    press("Home");
    press("Leave");
    expect(onHome).toHaveBeenCalledTimes(1);
  });

  it("asks in Vietnamese too", () => {
    show(<Practice onHome={vi.fn()} rand={seededRandomInt(4)} />, "vi");
    press("Trang chủ");
    expect(screen.getByRole("dialog", { name: "Rời ván luyện tập này?" })).toBeTruthy();
    // Not "Rời phòng": there is no room here.
    expect(button("Rời ván")).toBeTruthy();
  });

  it("stops the bots when the screen is left", () => {
    const { unmount } = show(<Practice onHome={vi.fn()} rand={seededRandomInt(5)} />);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("App navigation", () => {
  it("opens Home, Rules and Tutorial without ever connecting to the server", () => {
    const socket = new FakeSocket();
    render(<App store={createStore(socket)} bannerDelayMs={0} />);
    expect(screen.queryByText("Reconnecting…")).toBeNull();
    press("How to play");
    expect(screen.getByRole("heading", { level: 1, name: "How to play" })).toBeTruthy();
    expect(screen.queryByText("Reconnecting…")).toBeNull();
    press("Learn with a tutorial");
    expect(screen.getByRole("img", { name: "Lesson 1 of 4" })).toBeTruthy();
    press("Home");
    expect(button("Create Room")).toBeTruthy();
    expect(socket.connectCalls).toBe(0);
  });

  it("opening Practice while Create Room is still connecting gives up the connection", () => {
    const socket = new FakeSocket();
    render(<App store={createStore(socket)} bannerDelayMs={0} />);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "An" } });
    press("Create Room");
    expect(socket.connectCalls).toBe(1);
    expect(screen.getByText("Connecting…")).toBeTruthy();
    press("How to play");
    expect(socket.disconnectCalls).toBe(1);
    press("Home");
    expect(screen.queryByText("Connecting…")).toBeNull();
  });
});
