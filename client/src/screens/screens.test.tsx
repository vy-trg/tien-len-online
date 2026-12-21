import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { card, type Card } from "@tien-len/rules";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Lang } from "../i18n";
import { I18nProvider } from "../i18nContext";
import type { PlayerView, StateView } from "../protocol";
import { Home } from "./Home";
import { Lobby } from "./Lobby";
import { Results } from "./Results";
import { Table } from "./Table";

const show = (ui: ReactElement, lang: Lang = "en") =>
  render(<I18nProvider initial={lang}>{ui}</I18nProvider>);

const cards = (...texts: string[]): Card[] => texts.map(card);

const player = (seat: number, over: Partial<PlayerView> = {}): PlayerView => ({
  seat,
  name: `P${seat}`,
  cardCount: 13,
  bot: false,
  left: false,
  ...over,
});

function view(over: Partial<StateView> = {}): StateView {
  return {
    phase: "playing",
    seat: 0,
    host: 0,
    players: [player(0), player(1), player(2)],
    hand: cards("9H", "3S", "KC", "3C"),
    table: null,
    whoseTurn: 0,
    passed: [],
    disconnected: [],
    finishOrder: [],
    requiredCard: null,
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Home", () => {
  const props = () => ({
    create: vi.fn(async () => true),
    join: vi.fn(async () => true),
    error: null,
    notice: null,
  });

  it("shows the no-money note in both languages", () => {
    show(<Home {...props()} />, "en");
    expect(screen.getByText("No real money, no betting, no coins for sale")).toBeTruthy();
    show(<Home {...props()} />, "vi");
    expect(screen.getByText("Không dùng tiền thật, không cá cược, không bán xu")).toBeTruthy();
  });

  it("upper-cases the room code as you type and keeps it to 5 characters", () => {
    show(<Home {...props()} />);
    const input = screen.getByLabelText("Room code") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "ab c-d2ef" } });
    expect(input.value).toBe("ABCD2");
    expect(input.maxLength).toBe(5);
  });

  it("will not create a room without a name of 1-20 characters", () => {
    const p = props();
    show(<Home {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Create Room" }));
    expect(p.create).not.toHaveBeenCalled();
    expect(screen.getByText("Enter a name of 1–20 characters.")).toBeTruthy();
    expect((screen.getByLabelText("Your name") as HTMLInputElement).maxLength).toBe(20);

    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Create Room" }));
    expect(p.create).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "  An " } });
    fireEvent.click(screen.getByRole("button", { name: "Create Room" }));
    expect(p.create).toHaveBeenCalledWith("An");
  });

  it("joins only with a 5-character code and a name", () => {
    const p = props();
    show(<Home {...p} />);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Bo" } });
    fireEvent.change(screen.getByLabelText("Room code"), { target: { value: "ab" } });
    fireEvent.click(screen.getByRole("button", { name: "Join Room" }));
    expect(p.join).not.toHaveBeenCalled();
    expect(screen.getByText("A room code has 5 characters.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Room code"), { target: { value: "abcde" } });
    fireEvent.click(screen.getByRole("button", { name: "Join Room" }));
    expect(p.join).toHaveBeenCalledWith("ABCDE", "Bo");
  });

  it("fills the code from a shared link and remembers the name", () => {
    const p = props();
    const { unmount } = show(<Home {...p} initialCode="wxyz2" />);
    expect((screen.getByLabelText("Room code") as HTMLInputElement).value).toBe("WXYZ2");
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Cam" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Room" }));
    unmount();
    show(<Home {...p} />);
    expect((screen.getByLabelText("Your name") as HTMLInputElement).value).toBe("Cam");
  });

  it("shows the server's reason in the current language and the expired-session notice", () => {
    show(<Home {...props()} error="ROOM_NOT_FOUND" notice="SESSION_EXPIRED" />, "vi");
    expect(screen.getByText("Không có phòng nào với mã này.")).toBeTruthy();
    expect(screen.getByText("Phòng trước đó không còn nữa.")).toBeTruthy();
  });

  it("switches language, and remembers it", () => {
    show(<Home {...props()} />, "en");
    fireEvent.click(screen.getByRole("button", { name: "Switch language" }));
    expect(screen.getByRole("button", { name: "Tạo phòng" })).toBeTruthy();
    expect(localStorage.getItem("tienlen.lang")).toBe("vi");
    expect(document.documentElement.lang).toBe("vi");
  });
});

describe("Lobby", () => {
  const lobby = (over: Partial<StateView> = {}) =>
    view({ phase: "lobby", hand: [], players: [player(0), player(1)], ...over });
  const props = (v: StateView) => ({
    view: v,
    code: "K7Q2M",
    error: null,
    addBot: vi.fn(),
    start: vi.fn(),
    leave: vi.fn(),
  });

  it("shows the code, seats with their badges and empty seats", () => {
    show(
      <Lobby
        {...props(lobby({ disconnected: [1], players: [player(0), player(1, { bot: true })] }))}
      />,
    );
    expect(screen.getByTestId("room-code").textContent).toBe("K7Q2M");
    const seats = screen.getAllByRole("listitem");
    expect(seats).toHaveLength(4);
    expect(within(seats[0] as HTMLElement).getByText("Host")).toBeTruthy();
    expect(within(seats[0] as HTMLElement).getByText("You")).toBeTruthy();
    expect(within(seats[1] as HTMLElement).getByText("Bot")).toBeTruthy();
    expect(within(seats[1] as HTMLElement).getByText("Disconnected")).toBeTruthy();
    expect(within(seats[2] as HTMLElement).getByText("Empty seat")).toBeTruthy();
  });

  it("gives the host Start and Add bot, and Start needs 2 players", () => {
    const alone = props(lobby({ players: [player(0)] }));
    show(<Lobby {...alone} />);
    expect((screen.getByRole("button", { name: "Start Game" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("At least 2 players are needed to start.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add Bot" }));
    expect(alone.addBot).toHaveBeenCalled();
  });

  it("starts the game from the host's button", () => {
    const p = props(lobby());
    show(<Lobby {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    expect(p.start).toHaveBeenCalled();
  });

  it("disables Add bot when the room is full", () => {
    const full = lobby({ players: [0, 1, 2, 3].map((s) => player(s)) });
    show(<Lobby {...props(full)} />);
    expect((screen.getByRole("button", { name: "Add Bot" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("hides host controls from other players", () => {
    show(<Lobby {...props(lobby({ seat: 1 }))} />);
    expect(screen.queryByRole("button", { name: "Start Game" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Bot" })).toBeNull();
    expect(screen.getByText("Waiting for the host to start…")).toBeTruthy();
  });

  it("copies the code and says so", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show(<Lobby {...props(lobby())} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(screen.getByText("Copied")).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith("K7Q2M");
  });

  it("tells the player to copy by hand when the browser refuses", async () => {
    vi.stubGlobal("navigator", {});
    show(<Lobby {...props(lobby())} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(screen.getByText("Select the code and copy it by hand.")).toBeTruthy(),
    );
  });

  it("shares with navigator.share when it exists, with a link that opens Join", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share });
    show(<Lobby {...props(lobby())} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(share).toHaveBeenCalled());
    const arg = (share.mock.calls[0] as unknown as [{ url: string; text: string }])[0];
    expect(arg.url).toBe(`${location.origin}/?room=K7Q2M`);
    expect(arg.text).toContain("K7Q2M");
  });

  it("falls back to copying the link when sharing is not available", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show(<Lobby {...props(lobby())} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect((writeText.mock.calls[0] as unknown as [string])[0]).toContain("/?room=K7Q2M");
  });

  it("leaves, and shows the reason when that fails", () => {
    const p = { ...props(lobby()), error: "NOT_HOST" };
    show(<Lobby {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Leave Room" }));
    expect(p.leave).toHaveBeenCalled();
    expect(screen.getByText("Only the host can do that.")).toBeTruthy();
  });
});

describe("Table", () => {
  const props = (v: StateView, error: string | null = null) => ({
    view: v,
    error,
    play: vi.fn(async () => true),
    pass: vi.fn(),
  });
  const handButtons = () =>
    screen
      .getAllByRole("button")
      .filter((b) => b.classList.contains("hand-card")) as HTMLButtonElement[];

  it("gives every card an accessible name and sorts the hand low to high", () => {
    show(<Table {...props(view())} />);
    expect(handButtons().map((b) => b.getAttribute("aria-label"))).toEqual([
      "3 of spades",
      "3 of clubs",
      "9 of hearts",
      "king of clubs",
    ]);
  });

  it("names cards in Vietnamese too", () => {
    show(<Table {...props(view())} />, "vi");
    expect(handButtons().map((b) => b.getAttribute("aria-label"))).toEqual([
      "3 bích",
      "3 chuồn",
      "9 cơ",
      "già chuồn",
    ]);
  });

  it("lifts a card when tapped and puts it back when tapped again", () => {
    show(<Table {...props(view())} />);
    const three = screen.getByRole("button", { name: "3 of spades" });
    expect(three.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(three);
    expect(three.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(three);
    expect(three.getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps both cards when two taps land before React re-renders", () => {
    show(<Table {...props(view())} />);
    const a = screen.getByRole("button", { name: "3 of spades" });
    const b = screen.getByRole("button", { name: "3 of clubs" });
    act(() => {
      a.click();
      b.click();
    });
    expect(a.getAttribute("aria-pressed")).toBe("true");
    expect(b.getAttribute("aria-pressed")).toBe("true");
  });

  it("dims cards that cannot be part of a legal play, only on my turn", () => {
    const onTable = view({ table: { seat: 1, cards: cards("10D") } });
    const { unmount } = show(<Table {...props(onTable)} />);
    const dimmed = handButtons().filter((b) => b.hasAttribute("data-dimmed"));
    expect(dimmed.map((b) => b.getAttribute("aria-label"))).toEqual([
      "3 of spades",
      "3 of clubs",
      "9 of hearts",
    ]);
    unmount();

    show(<Table {...props({ ...onTable, whoseTurn: 1 })} />);
    expect(handButtons().some((b) => b.hasAttribute("data-dimmed"))).toBe(false);
  });

  it("sends the selected cards when Play is pressed, and clears the selection", async () => {
    const p = props(view());
    show(<Table {...p} />);
    const play = screen.getByRole("button", { name: "Play" }) as HTMLButtonElement;
    expect(play.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "3 of spades" }));
    fireEvent.click(screen.getByRole("button", { name: "3 of clubs" }));
    expect(screen.getByText("Selected: Pair")).toBeTruthy();
    fireEvent.click(play);
    expect(p.play).toHaveBeenCalledWith(cards("3S", "3C"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "3 of spades" }).getAttribute("aria-pressed")).toBe(
        "false",
      ),
    );
  });

  it("keeps the selection when the server rejects the play", async () => {
    const p = { ...props(view()), play: vi.fn(async () => false) };
    show(<Table {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "9 of hearts" }));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await waitFor(() => expect(p.play).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "9 of hearts" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("names a chop", () => {
    const four = cards("5S", "5C", "5D", "5H");
    const v = view({ hand: four, table: { seat: 1, cards: cards("2D") } });
    show(<Table {...props(v)} />);
    for (const b of handButtons()) fireEvent.click(b);
    expect(screen.getByText("Selected: Four of a kind · Chop")).toBeTruthy();
  });

  it("passes with the Pass button", () => {
    const p = props(view({ table: { seat: 1, cards: cards("10D") } }));
    show(<Table {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    expect(p.pass).toHaveBeenCalled();
  });

  it("disables Play and Pass when it is not my turn or I already passed", () => {
    const { unmount } = show(<Table {...props(view({ whoseTurn: 1 }))} />);
    expect((screen.getByRole("button", { name: "Pass" }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    show(<Table {...props(view({ passed: [0], table: { seat: 1, cards: cards("10D") } }))} />);
    expect((screen.getByRole("button", { name: "Pass" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Passed/)).toBeTruthy();
  });

  it("shows the reason under the buttons and keeps it while the player changes the selection", () => {
    show(<Table {...props(view(), "DOES_NOT_BEAT")} />);
    const reason = screen.getByText("That play doesn't beat the cards on the table.");
    const buttons = screen.getByRole("button", { name: "Play" }).parentElement as HTMLElement;
    expect(buttons.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reason.getAttribute("role")).toBe("alert");
    fireEvent.click(screen.getByRole("button", { name: "3 of spades" }));
    expect(screen.getByText("That play doesn't beat the cards on the table.")).toBeTruthy();
  });

  it("highlights the required first card and says why", () => {
    const v = view({ requiredCard: card("3S") });
    show(<Table {...props(v)} />);
    expect(screen.getByText("First play must include 3 of spades")).toBeTruthy();
    const required = handButtons().filter((b) => b.hasAttribute("data-required"));
    expect(required.map((b) => b.getAttribute("aria-label"))).toEqual(["3 of spades"]);
  });

  it("says whose turn it is in words", () => {
    const { unmount } = show(<Table {...props(view())} />);
    expect(screen.getByText("Your turn")).toBeTruthy();
    unmount();
    show(<Table {...props(view({ whoseTurn: 2 }))} />);
    expect(screen.getByText("P2's turn")).toBeTruthy();
  });

  it("shows opponents with card counts and badges", () => {
    const v = view({
      players: [player(0), player(1, { cardCount: 1 }), player(2, { bot: true })],
      passed: [1],
      disconnected: [1],
      whoseTurn: 2,
    });
    show(<Table {...props(v)} />);
    const items = screen.getAllByRole("listitem").filter((li) => li.classList.contains("opponent"));
    expect(items).toHaveLength(2);
    const byName = (n: string) => items.find((li) => li.textContent?.includes(n)) as HTMLElement;
    expect(within(byName("P1")).getByText("1 card")).toBeTruthy();
    expect(within(byName("P1")).getByText("Passed")).toBeTruthy();
    expect(within(byName("P1")).getByText("Disconnected")).toBeTruthy();
    expect(within(byName("P2")).getByText("Bot")).toBeTruthy();
    expect(within(byName("P2")).getByText("Playing now")).toBeTruthy();
    expect(byName("P2").getAttribute("aria-current")).toBe("true");
  });

  it("shows the play on the table and who made it", () => {
    show(<Table {...props(view({ table: { seat: 1, cards: cards("QD", "QH") } }))} />);
    expect(screen.getByText("P1 played Pair")).toBeTruthy();
    expect(screen.getByRole("img", { name: "queen of diamonds" })).toBeTruthy();
  });

  describe("hand layout", () => {
    const thirteen = cards(
      "3S",
      "3C",
      "4S",
      "5S",
      "6S",
      "7S",
      "8S",
      "9S",
      "10S",
      "JS",
      "QS",
      "KS",
      "AS",
    );
    const narrow = (matches: boolean) =>
      vi.stubGlobal("matchMedia", () => ({
        matches,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));

    it("uses two rows for 10+ cards on a narrow screen, and lifted cards stay lifted", () => {
      narrow(true);
      show(<Table {...props(view({ hand: thirteen }))} />);
      const rows = document.querySelectorAll(".hand-row");
      expect(rows).toHaveLength(2);
      expect(rows[0]?.children).toHaveLength(7);
      expect(rows[1]?.children).toHaveLength(6);
      const last = screen.getByRole("button", { name: "ace of spades" });
      fireEvent.click(last);
      expect(last.getAttribute("aria-pressed")).toBe("true");
    });

    it.each([
      { cards: 7, isNarrow: true, rows: 1 },
      { cards: 8, isNarrow: true, rows: 2 },
      { cards: 13, isNarrow: true, rows: 2 },
      { cards: 13, isNarrow: false, rows: 1 },
    ])(
      "shows $cards cards in $rows row(s) when narrow is $isNarrow",
      ({ cards, isNarrow, rows }) => {
        narrow(isNarrow);
        show(<Table {...props(view({ hand: thirteen.slice(0, cards) }))} />);
        expect(document.querySelectorAll(".hand-row")).toHaveLength(rows);
      },
    );
  });
});

describe("Results", () => {
  const done = (over: Partial<StateView> = {}) =>
    view({
      phase: "finished",
      whoseTurn: null,
      hand: [],
      players: [0, 1, 2, 3].map((s) => player(s, { cardCount: 0 })),
      finishOrder: [2, 0, 3, 1],
      ...over,
    });
  const props = (v: StateView) => ({ view: v, error: null, again: vi.fn(), leave: vi.fn() });

  it("lists the finish order 1st to 4th", () => {
    show(<Results {...props(done())} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("1stP2"),
      expect.stringContaining("2ndP0"),
      expect.stringContaining("3rdP3"),
      expect.stringContaining("4thP1"),
    ]);
    expect(within(rows[1] as HTMLElement).getByText("You")).toBeTruthy();
  });

  it("labels places in Vietnamese", () => {
    show(<Results {...props(done())} />, "vi");
    expect(screen.getByText("Nhất")).toBeTruthy();
    expect(screen.getByText("Bét")).toBeTruthy();
  });

  it("lets only the host play again", () => {
    const host = props(done());
    const { unmount } = show(<Results {...host} />);
    fireEvent.click(screen.getByRole("button", { name: "Play Again" }));
    expect(host.again).toHaveBeenCalled();
    unmount();

    show(<Results {...props(done({ seat: 1 }))} />);
    expect(screen.queryByRole("button", { name: "Play Again" })).toBeNull();
    expect(screen.getByText("Waiting for the host to start the next game…")).toBeTruthy();
  });

  it("leaves, and marks players who already left", () => {
    const left = done({ players: [0, 1, 2, 3].map((s) => player(s, { left: s === 2 })) });
    const p = props(left);
    show(<Results {...p} />);
    expect(screen.getByText("Left")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(p.leave).toHaveBeenCalled();
  });
});
