import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Lang } from "../i18n";
import { I18nProvider } from "../i18nContext";
import type { StateView, WaitingView } from "../protocol";
import { player, viewOf, waiter, waitingViewOf } from "../testing/view";
import { Results } from "./Results";
import { Table } from "./Table";
import { Waiting } from "./Waiting";

const handlers = () => ({
  again: vi.fn(),
  leave: vi.fn(),
  addBot: vi.fn(),
  pickBot: vi.fn(),
  setTimer: vi.fn(),
  setMatch: vi.fn(),
});
const wrap = (ui: React.ReactElement, lang: Lang = "en") =>
  render(<I18nProvider initial={lang}>{ui}</I18nProvider>);
function show(over: Partial<WaitingView> = {}, lang?: Lang) {
  const p = handlers();
  wrap(<Waiting {...p} code="K7PMX" error={null} view={waitingViewOf(over)} />, lang);
  return p;
}
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = (name: string) => fireEvent.click(button(name)!);
const rows = (name: string) =>
  within(screen.getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((li) => [...li.children].map((c) => c.textContent).join(" | "));

describe("the waiting screen", () => {
  it("says what happens next, who is there with their points, and who else waits", () => {
    show({ waiting: [waiter(0), waiter(1, { disconnected: true })] });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("You're in room K7PMX");
    expect(screen.getByRole("status").textContent).toBe(
      "A game is being playedYou'll be dealt in from the next game, with 0 points.",
    );
    expect(rows("In the room")).toEqual([
      "An | Host | +3 points",
      "Lan | +1 point",
      "Bot 1 | Bot · Medium | −1 point",
      "Bot 2 | Bot · Medium | −3 points",
    ]);
    expect(rows("Waiting for the next game")).toEqual(["Minh | You", "Bo | Disconnected"]);
    expect(button("Play Again")).toBeNull();
  });

  it("in Vietnamese, back in a match with the old points", () => {
    show(
      {
        match: { target: 10, points: [5, 3, 4, 0], lastGame: null, winner: null },
        waiting: [waiter(0, { back: true, points: 5, score: -3 })],
      },
      "vi",
    );
    expect(screen.getByRole("status").textContent).toBe(
      "Mọi người đang chơi dở một vánBạn sẽ được chia bài từ ván sau, vẫn giữ 5 điểm.",
    );
    expect(rows("Chờ ván sau")).toEqual(["Minh | Bạn | 5 điểm"]);
  });

  it("when the results are there: the host can start now, and whose seat it will be", () => {
    show({ phase: "finished" });
    expect(screen.getByRole("status").textContent).toContain(
      "The host can start the next game now.",
    );
    expect(rows("New in the next game")).toEqual([
      "Minh joins the next gameMinh takes Bot 2's seat.",
    ]);
    expect(button("Play Again")).toBeNull();
    expect(button("Change the seat for Minh")).toBeNull();
  });

  it("the host who waits has what is needed to go on, once the game is over", () => {
    const alone = {
      players: waitingViewOf().players.slice(2),
      waiting: [waiter(0, { host: true })],
    };
    show(alone);
    expect(button("Play Again")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("you're the host");
    cleanup();
    const p = show({ ...alone, phase: "finished" });
    press("Play Again");
    expect(p.again).toHaveBeenCalled();
    expect(button("Add Bot")).toBeTruthy();
    press("60 s");
    expect(p.setTimer).toHaveBeenCalledWith(60);
  });

  it("a host alone needs a bot first", () => {
    show({ phase: "finished", players: [], waiting: [waiter(0, { host: true })] });
    expect(button("Play Again")!.disabled).toBe(true);
    expect(screen.getByText("Add a bot to play again.")).toBeTruthy();
  });

  it("shows the rules with the invitation, and leaves after asking", () => {
    const p = show();
    press("Read the rules");
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.getByRole("heading", { name: "Invite friends" })).toBeTruthy();
    expect(sheet.getByRole("img", { name: "QR code to join room K7PMX" })).toBeTruthy();
    press("Close");
    press("Leave Room");
    expect(screen.getByText("You won't be dealt in. You can join again later.")).toBeTruthy();
    press("Leave");
    expect(p.leave).toHaveBeenCalled();
  });
});

describe("the results while someone waits", () => {
  const over = (more: Partial<StateView> = {}): StateView =>
    viewOf({
      phase: "finished",
      whoseTurn: null,
      hand: [],
      finishOrder: [0, 1, 2, 3],
      players: [
        player(0),
        player(1),
        player(2, { name: "Bot 1", bot: true, difficulty: "easy" }),
        player(3, { name: "Bot 2", bot: true, difficulty: "hard" }),
      ],
      waiting: [waiter(0, { replaces: 3 })],
      ...more,
    });
  function results(view: StateView) {
    const p = handlers();
    wrap(<Results {...p} code="K7PMX" error={null} view={view} />);
    return p;
  }

  it("the host sees which bot goes and can choose another", () => {
    const p = results(over());
    expect(rows("New in the next game")[0]).toContain("Minh takes Bot 2's seat.");
    press("Change the seat for Minh");
    expect(screen.getByRole("dialog", { name: "Which bot makes room for Minh?" })).toBeTruthy();
    expect(button("Bot 2 · Hard")!.getAttribute("aria-pressed")).toBe("true");
    press("Bot 1 · Easy");
    expect(p.pickBot).toHaveBeenCalledWith(0, 2);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button("Add Bot")).toBeNull();
    press("Play Again");
    expect(p.again).toHaveBeenCalled();
  });

  it("everyone else only sees it; someone who is back comes with their points", () => {
    results(
      over({
        seat: 1,
        waiting: [waiter(0, { replaces: 3 }), waiter(1, { back: true, score: 5, replaces: 2 })],
      }),
    );
    expect(rows("New in the next game")).toEqual([
      "Minh joins the next gameMinh takes Bot 2's seat.",
      "Bo is back with +5 pointsBo takes Bot 1's seat.",
    ]);
    expect(screen.queryByRole("button", { name: /^Change/ })).toBeNull();
  });

  it("one player and one who waits are enough for a game", () => {
    results(
      over({
        players: [player(0), player(1, { left: true })],
        finishOrder: [0, 1],
        waiting: [waiter(0)],
      }),
    );
    expect(button("Play Again")!.disabled).toBe(false);
    expect(rows("New in the next game")[0]).toContain("Minh takes a free seat.");
    expect(button("Add Bot")).toBeTruthy();
  });

  it("Invite opens the card, or says that the room is full", () => {
    results(over());
    press("Invite");
    const dialog = within(screen.getByRole("dialog", { name: "Invite friends" }));
    expect(dialog.getByRole("img")).toBeTruthy();
    expect(dialog.getByText("New players join from the next game.")).toBeTruthy();
    cleanup();
    results(over({ waiting: [waiter(0, { replaces: 3 }), waiter(1, { replaces: 2 })] }));
    press("Invite");
    expect(screen.getByText("The room is full: four people are here.")).toBeTruthy();
  });

  it("the last person with a seat does not close the room while someone waits", () => {
    results(over({ players: [player(0), player(1, { bot: true, difficulty: "easy" })] }));
    press("Leave");
    expect(screen.getByText("Your seat will be free.")).toBeTruthy();
  });
});

describe("the rules sheet at the table", () => {
  const table = (extra: object) =>
    wrap(<Table view={viewOf()} error={null} play={async () => true} pass={vi.fn()} {...extra} />);

  it("has the invitation in a room, and none in practice", () => {
    table({ invite: { code: "K7PMX", full: false } });
    press("Rules");
    expect(screen.getByRole("img", { name: "QR code to join room K7PMX" })).toBeTruthy();
    cleanup();
    table({ practice: { onHome: vi.fn(), hint: () => null } });
    press("Rules");
    expect(screen.queryByRole("heading", { name: "Invite friends" })).toBeNull();
  });
});
