import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { card, type Card } from "@tien-len/rules";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Lang } from "../i18n";
import { I18nProvider } from "../i18nContext";
import { StageContext } from "../components/Stage";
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
  difficulty: null,
  left: false,
  score: 0,
  ...over,
});

function view(over: Partial<StateView> = {}): StateView {
  return {
    phase: "playing",
    gameId: "room:1",
    seat: 0,
    host: 0,
    players: [player(0), player(1), player(2)],
    hand: cards("9H", "3S", "KC", "3C"),
    table: null,
    round: [],
    whoseTurn: 0,
    passed: [],
    disconnected: [],
    finishOrder: [],
    requiredCard: null,
    myStats: { roundsWon: 0, chops: 0 },
    turnSeconds: null,
    clock: null,
    pause: null,
    myAuto: null,
    waiting: [],
    match: null,
    turn: null,
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const nameField = () => screen.getByLabelText(/^(Your name|Tên của bạn)$/) as HTMLInputElement;
const codeField = () => screen.getByLabelText(/^(Room code|Mã phòng)$/) as HTMLInputElement;
const typeName = (value: string) => fireEvent.change(nameField(), { target: { value } });
const typeCode = (value: string) => fireEvent.change(codeField(), { target: { value } });
const named = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(named(name));
const isPrimary = (name: string) => named(name).classList.contains("btn-primary");

describe("Home", () => {
  const props = () => ({
    create: vi.fn(async () => true),
    join: vi.fn(async () => true),
    error: null,
    notice: null,
    onRules: vi.fn(),
    onTutorial: vi.fn(),
    onLeaveInvite: vi.fn(),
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

  it("remembers the name", () => {
    const p = props();
    const { unmount } = show(<Home {...p} />);
    typeName("Cam");
    press("Create Room");
    unmount();
    show(<Home {...p} />);
    expect(nameField().value).toBe("Cam");
  });

  it("shows the server's reason in the current language and the expired-session notice", () => {
    show(<Home {...props()} error="ROOM_NOT_FOUND" notice="SESSION_EXPIRED" />, "vi");
    expect(screen.getByText("Không có phòng nào với mã này.")).toBeTruthy();
    expect(screen.getByText("Phòng trước đó không còn nữa.")).toBeTruthy();
  });

  it("switches language, and remembers it", () => {
    show(<Home {...props()} />, "en");
    const group = screen.getByRole("group", { name: "Language / Ngôn ngữ" });
    const [en, viButton] = within(group).getAllByRole("button") as [HTMLElement, HTMLElement];
    expect([en, viButton].map((b) => b.textContent)).toEqual(["EN", "VI"]);
    expect([en, viButton].map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    fireEvent.click(viButton);
    expect([en, viButton].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(screen.getByRole("button", { name: "Tạo phòng" })).toBeTruthy();
    expect(localStorage.getItem("tienlen.lang")).toBe("vi");
    expect(document.documentElement.lang).toBe("vi");
  });
});

describe("Home: create or join", () => {
  const props = () => ({
    create: vi.fn(async () => true),
    join: vi.fn(async () => true),
    error: null,
    notice: null,
    onRules: vi.fn(),
    onTutorial: vi.fn(),
    onLeaveInvite: vi.fn(),
  });
  const describedBy = (el: HTMLElement) =>
    document.getElementById(el.getAttribute("aria-describedby") ?? "")?.textContent;

  it("has the name above both actions, in neither one's section", () => {
    show(<Home {...props()} />);
    const section = nameField().closest("section")!;
    expect(within(section).queryAllByRole("button")).toEqual([]);
    expect(section.contains(codeField())).toBe(false);
    for (const el of [named("Create Room"), codeField(), named("Join Room")]) {
      expect(nameField().compareDocumentPosition(el)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
  });

  it("makes Join the primary button only while the code is complete, without moving anything", () => {
    show(<Home {...props()} />);
    const order = () => screen.getAllByRole("button").map((b) => b.textContent);
    const before = order();
    for (const [code, joins] of [
      ["", false],
      ["ABCD", false],
      ["ABCDE", true],
      ["ABC", false],
    ] as const) {
      typeCode(code);
      expect([isPrimary("Join Room"), isPrimary("Create Room")]).toEqual([joins, !joins]);
      expect(order()).toEqual(before);
    }
  });

  it.each([
    { lang: "en" as const, hint: "Enter your name above, then join." },
    { lang: "vi" as const, hint: "Nhập tên của bạn ở trên rồi vào phòng nhé." },
  ])("asks for the name under a complete code ($lang)", ({ lang, hint }) => {
    show(<Home {...props()} />, lang);
    typeCode("ABCD");
    expect(screen.queryByText(hint)).toBeNull();
    typeCode("ABCDE");
    expect(describedBy(codeField())).toBe(hint);
    typeName("An");
    expect(screen.queryByText(hint)).toBeNull();
    expect(codeField().hasAttribute("aria-describedby")).toBe(false);
  });

  describe("from an invite link", () => {
    it.each([
      {
        lang: "en" as const,
        title: "You're invited to room WXYZ2",
        join: "Join Room",
        own: "Create my own room instead",
        create: "Create Room",
      },
      {
        lang: "vi" as const,
        title: "Bạn được mời vào phòng WXYZ2",
        join: "Vào phòng",
        own: "Tạo phòng riêng",
        create: "Tạo phòng",
      },
    ])(
      "offers only the name and Join, or a way out ($lang)",
      ({ lang, title, join, own, create }) => {
        const p = props();
        show(<Home {...p} initialCode="wxyz2" />, lang);
        expect(screen.getByRole("heading", { name: title })).toBeTruthy();
        expect(screen.queryByLabelText(/^(Room code|Mã phòng)$/)).toBeNull();
        expect(screen.queryByRole("button", { name: create })).toBeNull();
        expect(isPrimary(join)).toBe(true);
        typeName("An");
        press(join);
        expect(p.join).toHaveBeenCalledWith("WXYZ2", "An");

        press(own);
        expect(p.onLeaveInvite).toHaveBeenCalledOnce();
        expect(screen.queryByText(title)).toBeNull();
        expect(codeField().value).toBe("");
        expect(nameField().value).toBe("An");
        expect(isPrimary(create)).toBe(true);
        expect(document.activeElement).toBe(named(create));
      },
    );

    it.each(["", "ABC", "ABCDEF", "AB-DE"])("ignores a link whose code is %j", (code) => {
      show(<Home {...props()} initialCode={code} />);
      expect(screen.queryByText(/You're invited/)).toBeNull();
      expect(named("Create Room")).toBeTruthy();
    });

    it.each(["ROOM_NOT_FOUND", "ROOM_FULL", "GAME_ALREADY_STARTED"])(
      "keeps the reason and the way out after %s",
      (error) => {
        show(<Home {...props()} initialCode="ABCDE" error={error} />);
        expect(screen.getByRole("alert").textContent).not.toBe("");
        expect(named("Create my own room instead")).toBeTruthy();
        expect(named("Join Room")).toBeTruthy();
      },
    );

    it("needs a name", () => {
      const p = props();
      show(<Home {...p} initialCode="ABCDE" />);
      press("Join Room");
      expect(p.join).not.toHaveBeenCalled();
      expect(describedBy(nameField())).toBe("Enter your name (1–20 characters) to join.");
      expect(document.activeElement).toBe(nameField());
    });
  });

  describe("Create Room with something in the code field", () => {
    it.each([
      {
        lang: "en" as const,
        create: "Create Room",
        title: "Join room ABCDE or create a new one?",
        join: "Join ABCDE",
        fresh: "Create a new room",
      },
      {
        lang: "vi" as const,
        create: "Tạo phòng",
        title: "Vào phòng ABCDE hay tạo phòng mới?",
        join: "Vào ABCDE",
        fresh: "Tạo phòng mới",
      },
    ])("asks which one for a complete code ($lang)", ({ lang, create, title, join, fresh }) => {
      const p = props();
      show(<Home {...p} />, lang);
      typeName("An");
      typeCode("ABCDE");
      press(create);
      expect(screen.getByRole("dialog", { name: title })).toBeTruthy();
      expect(p.create).not.toHaveBeenCalled();
      expect([isPrimary(join), isPrimary(fresh)]).toEqual([true, false]);
      expect(document.activeElement).toBe(named(join));
      press(join);
      expect(p.join).toHaveBeenCalledWith("ABCDE", "An");
      expect(screen.queryByRole("dialog")).toBeNull();

      press(create);
      press(fresh);
      expect(p.create).toHaveBeenCalledWith("An");
      expect(p.join).toHaveBeenCalledOnce();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it.each([
      {
        lang: "en" as const,
        create: "Create Room",
        title: "Create a new room?",
        fresh: "Create a new room",
        back: "Go back",
      },
      {
        lang: "vi" as const,
        create: "Tạo phòng",
        title: "Tạo phòng mới?",
        fresh: "Tạo phòng mới",
        back: "Quay lại",
      },
    ])("confirms for an incomplete code ($lang)", ({ lang, create, title, fresh, back }) => {
      const p = props();
      show(<Home {...p} />, lang);
      typeName("An");
      typeCode("AB");
      press(create);
      expect(screen.getByRole("dialog", { name: title })).toBeTruthy();
      press(back);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(p.create).not.toHaveBeenCalled();
      press(create);
      press(fresh);
      expect(p.create).toHaveBeenCalledWith("An");
    });

    it.each(["Escape", "backdrop"])("closing with %s changes nothing", (how) => {
      const p = props();
      show(<Home {...p} />);
      typeName("An");
      typeCode("ABCDE");
      press("Create Room");
      const dialog = screen.getByRole("dialog");
      if (how === "Escape") fireEvent.keyDown(dialog, { key: "Escape" });
      else fireEvent.click(dialog.parentElement!);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect([nameField().value, codeField().value]).toEqual(["An", "ABCDE"]);
      expect(p.create).not.toHaveBeenCalled();
      expect(p.join).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(named("Create Room"));
    });

    it("checks the name before asking", () => {
      show(<Home {...props()} />);
      typeCode("ABCDE");
      press("Create Room");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(nameField());
      expect(describedBy(nameField())).toBe("Enter a name of 1–20 characters.");
    });
  });

  describe("a server error", () => {
    const home = (p: Partial<Parameters<typeof Home>[0]>) => <Home {...props()} {...p} />;
    /** Presses the button, then lets the server answer with `error`, as the store does. */
    function fail(button: string, error: string, over = {}, lang: Lang = "en") {
      const ui = (e: string | null) => (
        <I18nProvider initial={lang}>{home({ ...over, error: e })}</I18nProvider>
      );
      const { rerender } = render(ui(null));
      typeName("An");
      if (!("initialCode" in over) && /^(Join|Vào)/.test(button)) typeCode("ABCDE");
      press(button);
      rerender(ui(error));
      return (e: string | null) => rerender(ui(e));
    }

    it.each([
      ["en", "Join Room", "There is no room with that code.", {}],
      ["vi", "Vào phòng", "Không có phòng nào với mã này.", {}],
      ["en", "Create Room", "There is no room with that code.", {}],
      ["vi", "Tạo phòng", "Không có phòng nào với mã này.", {}],
      ["en", "Join Room", "There is no room with that code.", { initialCode: "ABCDE" }],
      ["vi", "Vào phòng", "Không có phòng nào với mã này.", { initialCode: "ABCDE" }],
    ] as const)("%s: is announced once, right under %s", (lang, button, text, over) => {
      fail(button, "ROOM_NOT_FOUND", over, lang);
      expect(screen.getAllByText(text)).toHaveLength(1);
      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(named(button).nextElementSibling).toBe(screen.getByRole("alert"));
      expect(screen.getByRole("alert").textContent).toBe(text);
    });

    it("stays under its own button when another press never reaches the server", () => {
      fail("Create Room", "NETWORK");
      press("Join Room"); // no code yet
      expect(named("Create Room").nextElementSibling).toBe(screen.getByRole("alert"));
    });

    it("is under Join when joining was chosen in the dialog", () => {
      const { rerender } = render(<I18nProvider initial="en">{home({})}</I18nProvider>);
      typeName("An");
      typeCode("ABCDE");
      press("Create Room");
      press("Join ABCDE");
      rerender(<I18nProvider initial="en">{home({ error: "ROOM_FULL" })}</I18nProvider>);
      expect(named("Join Room").nextElementSibling).toBe(screen.getByRole("alert"));
    });

    it("is scrolled into view each time it appears, only as far as needed", () => {
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
      const answer = fail("Join Room", "ROOM_FULL");
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
      expect(scroll.mock.contexts[0]).toBe(screen.getByRole("alert"));
      answer(null);
      expect(scroll).toHaveBeenCalledOnce();
      answer("ROOM_FULL");
      expect(scroll).toHaveBeenCalledTimes(2);
      scroll.mockRestore();
    });
  });

  it.each([
    { lang: "en" as const, join: "Join Room", error: "Enter your name (1–20 characters) to join." },
    { lang: "vi" as const, join: "Vào phòng", error: "Nhập tên (1–20 ký tự) để vào phòng." },
  ])("joining without a name goes to the name field and says why ($lang)", (c) => {
    const p = props();
    show(<Home {...p} />, c.lang);
    typeCode("ABCDE");
    press(c.join);
    expect(p.join).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(nameField());
    expect(describedBy(nameField())).toBe(c.error);
  });

  describe("Enter", () => {
    const enter = (el: HTMLElement, init = {}) => fireEvent.keyDown(el, { key: "Enter", ...init });

    it.each([
      ["name", nameField],
      ["code", codeField],
    ])("in the %s field does what the primary button does", (_which, field) => {
      const p = props();
      show(<Home {...p} />);
      typeName("An");
      enter(field());
      expect(p.create).toHaveBeenCalledWith("An");
      typeCode("ABCDE");
      enter(field());
      expect(p.join).toHaveBeenCalledWith("ABCDE", "An");
      expect(p.create).toHaveBeenCalledOnce();
    });

    it("joins from an invite", () => {
      const p = props();
      show(<Home {...p} initialCode="ABCDE" />);
      typeName("An");
      enter(nameField());
      expect(p.join).toHaveBeenCalledWith("ABCDE", "An");
    });

    it("with an incomplete code asks first, and the same key press cannot answer", () => {
      const p = props();
      show(<Home {...p} />);
      typeName("An");
      typeCode("AB");
      // fireEvent returns false when the default action, a press of the newly focused button, is off.
      expect(enter(codeField())).toBe(false);
      expect(screen.getByRole("dialog", { name: "Create a new room?" })).toBeTruthy();
      expect(p.create).not.toHaveBeenCalled();
    });

    it("is ignored while an IME is composing", () => {
      const p = props();
      show(<Home {...p} />);
      typeName("Vy");
      enter(nameField(), { isComposing: true });
      enter(nameField(), { keyCode: 229 }); // Safari: composition just ended with this key
      typeCode("ABCDE");
      enter(codeField(), { isComposing: true });
      expect(p.create).not.toHaveBeenCalled();
      expect(p.join).not.toHaveBeenCalled();
    });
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
        setTimer={vi.fn()}
        setMatch={vi.fn()}
        {...props(
          lobby({
            disconnected: [1],
            players: [player(0), player(1, { bot: true, difficulty: "hard" })],
          }),
        )}
      />,
    );
    expect(screen.getByTestId("room-code").textContent).toBe("K7Q2M");
    const seats = screen.getAllByRole("listitem");
    expect(seats).toHaveLength(4);
    expect(within(seats[0] as HTMLElement).getByText("Host")).toBeTruthy();
    expect(within(seats[0] as HTMLElement).getByText("You")).toBeTruthy();
    expect(within(seats[1] as HTMLElement).getByText("Bot · Hard")).toBeTruthy();
    expect(within(seats[1] as HTMLElement).getByText("Disconnected")).toBeTruthy();
    expect(within(seats[2] as HTMLElement).getByText("Empty seat")).toBeTruthy();
  });

  it("gives the host Start and Add bot, and Start needs 2 players", () => {
    const alone = props(lobby({ players: [player(0)] }));
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...alone} />);
    expect((screen.getByRole("button", { name: "Start Game" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("At least 2 players are needed to start.")).toBeTruthy();
  });

  it("Add bot opens a level menu; picking a level adds that bot and closes it", () => {
    const p = props(lobby({ players: [player(0)] }));
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Add Bot" }));
    const menu = screen.getByRole("dialog", { name: "Add Bot" });
    const levels = within(menu).getAllByRole("button");
    expect(levels.map((b) => b.textContent)).toEqual(["Easy", "Medium", "Hard", "Cancel"]);
    expect(document.activeElement).toBe(levels[0]);
    fireEvent.click(within(menu).getByRole("button", { name: "Hard" }));
    expect(p.addBot).toHaveBeenCalledWith("hard");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Esc closes the level menu without adding a bot and gives focus back", () => {
    const p = props(lobby({ players: [player(0)] }));
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...p} />);
    const open = screen.getByRole("button", { name: "Add Bot" });
    open.focus();
    fireEvent.click(open);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(p.addBot).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(open);
  });

  it("names the levels in Vietnamese", () => {
    const players = [player(0), player(1, { bot: true, difficulty: "medium" })];
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...props(lobby({ players }))} />, "vi");
    expect(screen.getByText("Bot · Trung bình")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thêm bot" }));
    const menu = screen.getByRole("dialog");
    expect(
      within(menu)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Dễ", "Trung bình", "Khó", "Hủy"]);
  });

  it("starts the game from the host's button", () => {
    const p = props(lobby());
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    expect(p.start).toHaveBeenCalled();
  });

  it("disables Add bot when the room is full", () => {
    const full = lobby({ players: [0, 1, 2, 3].map((s) => player(s)) });
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...props(full)} />);
    expect((screen.getByRole("button", { name: "Add Bot" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("hides host controls from other players", () => {
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...props(lobby({ seat: 1 }))} />);
    expect(screen.queryByRole("button", { name: "Start Game" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Bot" })).toBeNull();
    expect(screen.getByText("Waiting for the host to start…")).toBeTruthy();
  });

  it("copies the code and says so", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...props(lobby())} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(screen.getByText("Copied")).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith("K7Q2M");
  });

  it("tells the player to copy by hand when the browser refuses", async () => {
    vi.stubGlobal("navigator", {});
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...props(lobby())} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(screen.getByText("Select the code and copy it by hand.")).toBeTruthy(),
    );
  });

  it("shares with navigator.share when it exists, with a link that opens Join", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share });
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...props(lobby())} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(share).toHaveBeenCalled());
    const arg = (share.mock.calls[0] as unknown as [{ url: string; text: string }])[0];
    expect(arg.url).toBe(`${location.origin}/?room=K7Q2M`);
    expect(arg.text).toContain("K7Q2M");
  });

  it("falls back to copying the link when sharing is not available", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...props(lobby())} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect((writeText.mock.calls[0] as unknown as [string])[0]).toContain("/?room=K7Q2M");
  });

  it.each(["Home", "Leave Room"])("%s asks first, then leaves", (name) => {
    const p = props(lobby());
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...p} />);
    fireEvent.click(screen.getByRole("button", { name }));
    const dialog = screen.getByRole("dialog", { name: "Leave this room?" });
    expect(within(dialog).getByText("Your seat will be freed for someone else.")).toBeTruthy();
    expect(p.leave).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Leave" }));
    expect(p.leave).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says the room closes when no other human is in it", () => {
    show(
      <Lobby
        setTimer={vi.fn()}
        setMatch={vi.fn()}
        {...props(lobby({ players: [player(0), player(1, { bot: true })] }))}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    expect(screen.getByText("Nobody else is here, so the room will close.")).toBeTruthy();
  });

  it("shows the reason when an action fails", () => {
    show(<Lobby setTimer={vi.fn()} setMatch={vi.fn()} {...props(lobby())} error="NOT_HOST" />);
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

  it("marks cards that are part of a legal play, only on my turn", () => {
    const onTable = view({ table: { seat: 1, cards: cards("10D"), chop: false } });
    const { unmount } = show(<Table {...props(onTable)} />);
    const marked = handButtons().filter((b) => b.getAttribute("aria-description") === "playable");
    expect(marked.map((b) => b.getAttribute("aria-label"))).toEqual(["king of clubs"]);
    expect(marked.every((b) => b.hasAttribute("data-playable"))).toBe(true);
    expect(handButtons().filter((b) => b.hasAttribute("data-playable"))).toHaveLength(1);
    // The dot goes while the card is selected; screen readers still hear that it is playable.
    fireEvent.click(marked[0]!);
    expect(marked[0]!.hasAttribute("data-playable")).toBe(false);
    expect(marked[0]!.getAttribute("aria-description")).toBe("playable");
    fireEvent.click(marked[0]!);
    expect(marked[0]!.hasAttribute("data-playable")).toBe(true);
    unmount();

    show(<Table {...props({ ...onTable, whoseTurn: 1 })} />);
    expect(handButtons().some((b) => b.hasAttribute("data-playable"))).toBe(false);
  });

  it("sends the selected cards when Play is pressed, and clears the selection", async () => {
    const p = props(view());
    show(<Table {...p} />);
    const play = screen.getByRole("button", { name: "Play" }) as HTMLButtonElement;
    expect(play.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "3 of spades" }));
    fireEvent.click(screen.getByRole("button", { name: "3 of clubs" }));
    expect(screen.getByText("Pair of 3s")).toBeTruthy();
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
    const v = view({ hand: four, table: { seat: 1, cards: cards("2D"), chop: false } });
    show(<Table {...props(v)} />);
    for (const b of handButtons()) fireEvent.click(b);
    expect(screen.getByText("Four 5s · Chop")).toBeTruthy();
  });

  it("passes with the Pass button", () => {
    const p = props(view({ table: { seat: 1, cards: cards("10D"), chop: false } }));
    show(<Table {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    expect(p.pass).toHaveBeenCalled();
  });

  it("disables Play and Pass when it is not my turn or I already passed", () => {
    const { unmount } = show(<Table {...props(view({ whoseTurn: 1 }))} />);
    expect((screen.getByRole("button", { name: "Pass" }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    show(
      <Table
        {...props(view({ passed: [0], table: { seat: 1, cards: cards("10D"), chop: false } }))}
      />,
    );
    expect((screen.getByRole("button", { name: "Pass" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Passed/)).toBeTruthy();
  });

  it("disables Pass when I lead, because there is nothing to pass on", () => {
    const p = props(view());
    const { unmount } = show(<Table {...p} />);
    const pass = () => screen.getByRole("button", { name: "Pass" }) as HTMLButtonElement;
    expect(pass().disabled).toBe(true);
    fireEvent.click(pass());
    expect(p.pass).not.toHaveBeenCalled();
    unmount();
    show(<Table {...props(view({ table: { seat: 1, cards: cards("10D"), chop: false } }))} />);
    expect(pass().disabled).toBe(false);
  });

  it("shows the reason in the place of the hint until the player touches a card", () => {
    const table = (error: string | null) => (
      <I18nProvider initial="en">
        <Table {...props(view(), error)} />
      </I18nProvider>
    );
    const { container, rerender } = render(table(null));
    // Cards touched before the error must not hide it.
    fireEvent.click(screen.getByRole("button", { name: "9 of hearts" }));
    rerender(table("DOES_NOT_BEAT"));
    const hint = container.querySelector(".selection") as HTMLElement;
    const text = "That play doesn't beat the cards on the table.";
    const reason = screen.getByRole("alert");
    expect(reason.textContent).toBe(text);
    expect(reason.parentElement).toBe(hint.parentElement);
    expect(hint.hidden).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "3 of spades" }));
    expect(screen.queryByText(text)).toBeNull();
    expect(hint.hidden).toBe(false);
    // The next action clears the error; failing the same way again is news.
    rerender(table(null));
    rerender(table("DOES_NOT_BEAT"));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("highlights the required first card, and names it once until another card is selected", () => {
    const v = view({ requiredCard: card("3S") });
    const { container } = show(<Table {...props(v)} />);
    const hint = () => container.querySelector(".selection")!.textContent;
    expect(screen.getAllByText(/3♠/)).toHaveLength(1);
    expect(hint()).toBe("Tap cards to select them");
    fireEvent.click(screen.getByRole("button", { name: "9 of hearts" }));
    expect(hint()).toMatch(/First play must include 3♠/);
    const required = handButtons().filter((b) => b.hasAttribute("data-required"));
    expect(required.map((b) => b.getAttribute("aria-label"))).toEqual(["3 of spades"]);
  });

  it.each([
    {
      lang: "en" as const,
      first: "The table is empty. Lead a play that includes 3♠\uFE0E.",
      later: "The table is empty. Lead any play.",
    },
    {
      lang: "vi" as const,
      first: "Bàn đang trống. Bạn đánh trước, nước này phải có 3♠\uFE0E.",
      later: "Bàn đang trống. Bạn đánh trước.",
    },
  ])("names the required card on the first lead only ($lang)", ({ lang, first, later }) => {
    const { unmount } = show(<Table {...props(view({ requiredCard: card("3S") }))} />, lang);
    expect(screen.getByText(first)).toBeTruthy();
    expect(screen.queryByText(later)).toBeNull();
    unmount();
    show(<Table {...props(view())} />, lang);
    expect(screen.getByText(later)).toBeTruthy();
  });

  it("says whose turn it is in words", () => {
    const { unmount } = show(<Table {...props(view())} />);
    expect(screen.getByText("Your turn")).toBeTruthy();
    unmount();
    show(<Table {...props(view({ whoseTurn: 2 }))} />);
    expect(screen.getByText("P2's turn")).toBeTruthy();
  });

  describe("the seats", () => {
    const opponents = () =>
      screen.getAllByRole("listitem").filter((li) => li.classList.contains("opponent"));
    const seatOf = (name: string) =>
      opponents().find((li) => li.textContent?.includes(name)) as HTMLElement;
    const status = (name: string) => seatOf(name).querySelector(".player-status")?.textContent;

    it("show a card back for each card, and tell screen readers how many", () => {
      const v = view({
        players: [player(0), player(1, { cardCount: 8 }), player(2)],
        whoseTurn: 2,
      });
      show(<Table {...props(v)} />);
      expect(opponents()).toHaveLength(2);
      expect(seatOf("P1").querySelectorAll(".card-back")).toHaveLength(8);
      expect(within(seatOf("P1")).getByText(/8 cards/).className).toBe("sr-only");
      expect(seatOf("P2").getAttribute("aria-current")).toBe("true");
    });

    it("show one status, the most important; screen readers get them all", () => {
      const v = view({
        players: [
          player(0),
          player(1, { cardCount: 1 }),
          player(2, { bot: true, difficulty: "easy" }),
          player(3, { cardCount: 1 }),
        ],
        passed: [1, 2, 3],
        disconnected: [1],
      });
      show(<Table {...props(v)} />);
      expect(status("P1")).toBe("Disconnected");
      expect(seatOf("P1").textContent).toMatch(/1 card left!.*Passed/);
      expect(status("P2")).toBe("Passed");
      expect(seatOf("P2").textContent).toContain("Bot · Easy");
      expect(status("P3")).toBe("1 card left!");
    });

    it.each([
      [2, ["top"]],
      [3, ["left", "right"]],
      [4, ["left", "top", "right"]],
    ])("are around the table with %i players", (count, places) => {
      const players = Array.from({ length: count }, (_, seat) => player(seat));
      show(<Table {...props(view({ players }))} />);
      expect(opponents().map((li) => li.dataset.at)).toEqual(places);
      expect(opponents().at(-1)?.textContent).toContain(`P${count - 1}`);
    });

    it("keep room for every status they can get, so that the cards beside it never move", () => {
      const players = [player(0), player(1, { bot: true, difficulty: "easy" }), player(2)];
      show(<Table {...props(view({ players }))} />);
      const room = (name: string) =>
        [...seatOf(name).querySelectorAll<HTMLElement>("[data-text]")].map((e) => e.dataset.text);
      const always = ["Disconnected", "Out of cards", "1 card left!", "Passed"];
      expect(room("P2")).toEqual(always);
      expect(room("P1")).toEqual([...always, "Bot · Easy"]);
    });

    it("mark the level of a bot, which low screens hide, but no other status", () => {
      const bot = { bot: true, difficulty: "easy" } as const;
      const players = [
        player(0),
        player(1, bot),
        player(2, bot),
        player(3, { ...bot, cardCount: 1 }),
      ];
      show(<Table {...props(view({ players, passed: [2] }))} />);
      const status = (name: string) => seatOf(name).querySelector(".player-status")!;
      expect(status("P1").textContent).toBe("Bot · Easy");
      expect(status("P1").hasAttribute("data-level")).toBe(true);
      expect(status("P2").textContent).toBe("Passed");
      expect(status("P2").hasAttribute("data-level")).toBe(false);
      expect(status("P3").textContent).toBe("1 card left!");
      expect(status("P3").hasAttribute("data-level")).toBe(false);
    });

    it("stay in place when a player leaves", () => {
      const players = [player(0), player(1), player(2, { left: true, cardCount: 0 }), player(3)];
      show(<Table {...props(view({ players }))} />);
      expect(seatOf("P2").dataset.at).toBe("top");
      expect(status("P2")).toBe("Left");
      expect(seatOf("P2").querySelector(".card-back")).toBeNull();
    });
  });

  describe("the cards on the table", () => {
    const pair = { seat: 1, cards: cards("QD", "QH"), chop: false };

    it("come from the player's side; only screen readers are told who played what", () => {
      const { container } = show(<Table {...props(view({ table: pair }))} />);
      expect(screen.getByText("P1 played Pair of Qs").className).toBe("sr-only");
      expect(screen.getByRole("img", { name: "queen of diamonds" })).toBeTruthy();
      expect(container.querySelector<HTMLElement>(".table-play")?.dataset.from).toBe("left");
    });

    it.each([
      ["en", "Chop!", "P1 played Four 5s · Chop"],
      ["vi", "Chặt!", "P1 đánh Tứ quý 5 · Chặt"],
    ] as const)("say only that it is a chop, without a name (%s)", (lang, text, spoken) => {
      const chop = { seat: 1, cards: cards("5S", "5C", "5D", "5H"), chop: true };
      const { container } = show(<Table {...props(view({ table: chop }))} />, lang);
      expect(container.querySelector(".chop")?.textContent).toBe(text);
      expect(screen.getByText(spoken).className).toBe("sr-only");
    });

    it("keep the earlier plays of the round next to them, oldest first, without names", () => {
      const round = [cards("4S", "4C"), cards("5S", "5D")];
      const { container } = show(<Table {...props(view({ table: pair, round }))} />);
      const earlier = container.querySelector(".earlier") as HTMLElement;
      expect(earlier.textContent?.replaceAll("\uFE0E", "")).toBe("4♠4♣5♠5♦");
      const labels = within(earlier)
        .getAllByRole("img")
        .map((play) => play.getAttribute("aria-label"));
      expect(labels).toEqual(["4 of spades, 4 of clubs", "5 of spades, 5 of diamonds"]);
    });
  });

  it.each([
    ["en", "Table direction: Portrait"],
    ["vi", "Hướng bàn chơi: Dọc"],
  ] as const)(
    "has a button for the other direction where it changes something (%s)",
    (lang, name) => {
      const toggle = vi.fn();
      const stage = {
        layout: "landscape",
        rotated: true,
        canSwitch: true,
        connection: null,
        toast: null,
      } as const;
      const { unmount } = show(
        <StageContext value={{ ...stage, toggle }}>
          <Table {...props(view())} />
        </StageContext>,
        lang,
      );
      fireEvent.click(screen.getByRole("button", { name }));
      expect(toggle).toHaveBeenCalledOnce();
      unmount();
      show(<Table {...props(view())} />, lang);
      expect(screen.queryByRole("button", { name })).toBeNull();
    },
  );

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
    const handWidth = (px: number) =>
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px);
    afterEach(() => vi.restoreAllMocks());

    it.each([296, 336, 366, 1076])("keeps 13 cards in one row at %s px", (width) => {
      handWidth(width);
      show(<Table {...props(view({ hand: thirteen }))} />);
      const buttons = handButtons();
      expect(buttons).toHaveLength(13);
      expect(new Set(buttons.map((b) => b.parentElement)).size).toBe(1);
      const last = screen.getByRole("button", { name: "ace of spades" });
      fireEvent.click(last);
      expect(last.getAttribute("aria-pressed")).toBe("true");
    });

    it("overlaps a long play on the table, lowest card first", () => {
      handWidth(300);
      const straight = cards("5D", "3S", "4S", "6S", "7S", "8S", "9S", "10S", "JS", "QS");
      show(<Table {...props(view({ table: { seat: 1, cards: straight, chop: false } }))} />);
      const placed = screen.getAllByRole("img");
      expect(placed[0]?.getAttribute("alt")).toBe("3 of spades");
      expect(placed.slice(1).every((c) => parseFloat(c.style.marginLeft) < 0)).toBe(true);
    });
  });

  describe("swipe to select", () => {
    // Cards 24px apart, as on a phone.
    const middle = (index: number) => ({ clientX: index * 24 + 12, clientY: 50, isPrimary: true });
    const hand = cards("3S", "4S", "5S", "6S", "9H");
    const setup = () => {
      const v = view({ hand });
      show(<Table {...props(v)} />);
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        const index = handButtons().indexOf(this as HTMLButtonElement);
        return index < 0 ? new DOMRect(0, 0, 400, 100) : new DOMRect(index * 24, 0, 72, 100);
      });
      return handButtons();
    };
    const pressed = () => handButtons().map((b) => b.getAttribute("aria-pressed") === "true");
    afterEach(() => vi.restoreAllMocks());

    it("selects a straight, each card once even when the finger goes back", () => {
      const [first] = setup() as [HTMLButtonElement];
      fireEvent.pointerDown(first, middle(0));
      for (const i of [1, 2, 1, 2]) fireEvent.pointerMove(first, { ...middle(i), buttons: 1 });
      fireEvent.pointerUp(first, middle(2));
      fireEvent.click(first, { detail: 1 });
      expect(pressed()).toEqual([true, true, true, false, false]);
      expect(screen.getByText("Straight 3–5")).toBeTruthy();
    });

    it("does not skip cards when the finger moves fast", () => {
      const [first] = setup() as [HTMLButtonElement];
      fireEvent.pointerDown(first, middle(0));
      fireEvent.pointerMove(first, { ...middle(3), buttons: 1 });
      expect(pressed()).toEqual([true, true, true, true, false]);
    });

    it("toggles one card on a tap, and again on the next tap", () => {
      const third = setup()[2] as HTMLButtonElement;
      const tap = () => {
        fireEvent.pointerDown(third, middle(2));
        fireEvent.pointerUp(third, middle(2));
        fireEvent.click(third, { detail: 1 });
      };
      tap();
      expect(pressed()).toEqual([false, false, true, false, false]);
      tap();
      expect(pressed()).toEqual([false, false, false, false, false]);
      // The keyboard sends a click with no pointer events before it.
      fireEvent.click(third, { detail: 0 });
      expect(pressed()[2]).toBe(true);
    });

    it("previews only the card under the finger, until it is lifted", () => {
      const [first] = setup() as [HTMLButtonElement];
      const preview = () => handButtons().findIndex((b) => b.hasAttribute("data-touched"));
      fireEvent.pointerDown(first, middle(0));
      expect(preview()).toBe(0);
      fireEvent.pointerMove(first, { ...middle(1), buttons: 1 });
      expect(preview()).toBe(1);
      fireEvent.pointerUp(first, middle(1));
      expect(preview()).toBe(-1);
    });
  });

  describe("swipe to select on a rotated table", () => {
    afterEach(() => vi.restoreAllMocks());

    it("follows the finger down the upright phone, and stops beside the hand", () => {
      const hand = cards("3S", "4S", "5S", "6S", "9H");
      const stage = { layout: "landscape", rotated: true, canSwitch: true } as const;
      show(
        <StageContext value={{ ...stage, toggle: vi.fn(), connection: null, toast: null }}>
          <Table {...props(view({ hand }))} />
        </StageContext>,
      );
      // Turned clockwise: the first card is at the top of the screen, the hand's top at the right.
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        const index = handButtons().indexOf(this as HTMLButtonElement);
        return index < 0 ? new DOMRect(0, 0, 100, 400) : new DOMRect(0, index * 24, 100, 72);
      });
      const at = (index: number, clientX = 50) => ({
        clientX,
        clientY: index * 24 + 12,
        isPrimary: true,
        buttons: 1,
      });
      const [first] = handButtons() as [HTMLButtonElement];
      fireEvent.pointerDown(first, at(0));
      fireEvent.pointerMove(first, at(2));
      fireEvent.pointerMove(first, at(4, 150));
      const pressed = handButtons().map((b) => b.getAttribute("aria-pressed") === "true");
      expect(pressed).toEqual([true, true, true, false, false]);
    });
  });

  it("shows only the original card art, with nothing drawn over it", () => {
    show(<Table {...props(view({ hand: cards("10H") }))} />);
    const [button] = handButtons();
    expect([...(button?.children ?? [])].map((c) => c.tagName)).toEqual(["IMG"]);
    expect(button?.textContent).toBe("");
    expect(button?.querySelector("img")?.getAttribute("src")).toBe("/cards/10H.svg");
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
  });

  describe("Play button", () => {
    const playButton = () => screen.getByRole("button", { name: "Play" }) as HTMLButtonElement;
    const pairOfEights = { seat: 1, cards: cards("8S", "8D"), chop: false };

    it("is enabled only while the selection is a legal play, and says why not", () => {
      show(<Table {...props(view({ hand: cards("9S", "9C", "KC"), table: pairOfEights }))} />);
      expect(playButton().disabled).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "9 of spades" }));
      expect(playButton().disabled).toBe(true);
      expect(screen.getByText(/Needs a pair higher than the pair of 8s/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "9 of clubs" }));
      expect(playButton().disabled).toBe(false);
      expect(screen.getByText("Pair of 9s")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "king of clubs" }));
      expect(playButton().disabled).toBe(true);
      expect(screen.getByText("Not a valid combination")).toBeTruthy();
    });

    it("stays disabled without the required card and when it is not my turn", () => {
      const first = show(<Table {...props(view({ requiredCard: card("3C") }))} />);
      fireEvent.click(screen.getByRole("button", { name: "9 of hearts" }));
      expect(playButton().disabled).toBe(true);
      expect(screen.getByText(/First play must include 3♣/)).toBeTruthy();
      first.unmount();
      show(<Table {...props(view({ whoseTurn: 1 }))} />);
      fireEvent.click(screen.getByRole("button", { name: "9 of hearts" }));
      expect(playButton().disabled).toBe(true);
    });
  });

  it.each([
    { lang: "en" as const, text: "You finished 1st · Waiting for the others", order: [0] },
    { lang: "vi" as const, text: "Bạn đã về Nhất · Đang chờ những người khác", order: [0] },
    { lang: "en" as const, text: "You finished 2nd · Waiting for the others", order: [2, 0] },
    { lang: "vi" as const, text: "Bạn đã về Nhì · Đang chờ những người khác", order: [2, 0] },
  ])(
    "tells a finished player their place in $lang and hides Pass and Play",
    ({ lang, text, order }) => {
      const v = view({
        hand: [],
        finishOrder: order,
        whoseTurn: 1,
        table: { seat: 1, cards: cards("9D"), chop: false },
      });
      show(<Table {...props(v)} />, lang);
      expect(screen.getByText(text)).toBeTruthy();
      expect(
        screen.queryByText(lang === "en" ? "Tap cards to select them" : "Chạm vào bài để chọn"),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: lang === "en" ? "Play" : "Đánh" })).toBeNull();
      expect(screen.queryByRole("button", { name: lang === "en" ? "Pass" : "Bỏ lượt" })).toBeNull();
      expect(screen.getByText(lang === "en" ? "P1's turn" : "Lượt của P1")).toBeTruthy();
      expect(
        screen.getByRole("img", { name: lang === "en" ? "9 of diamonds" : "9 rô" }),
      ).toBeTruthy();
    },
  );

  it.each([
    ["en", "Left"],
    ["vi", "Đã rời"],
  ] as const)("shows only that a player left, without a number of cards (%s)", (lang, left) => {
    const players = [player(0), player(1, { left: true, cardCount: 0 }), player(2)];
    show(<Table {...props(view({ players }))} />, lang);
    const seat = [...document.querySelectorAll(".opponent")].find((e) =>
      e.textContent?.includes("P1"),
    )!;
    expect(seat.querySelector(".player-status")?.textContent).toBe(left);
    expect(seat.querySelector(".card-back")).toBeNull();
    expect(seat.textContent).not.toMatch(/\d (cards|lá)/);
  });

  const EN_LEAVE = {
    title: "Leave this room?",
    stay: "Keep playing",
    leave: "Leave",
    home: "Home",
    hand: "You will be out of this game. If you come back, you play from the next one.",
    out: "Your place in this game stays. If you come back, you play from the next game.",
    closes: "Nobody else is here, so the room will close.",
  };
  const VI_LEAVE = {
    title: "Rời phòng này?",
    stay: "Chơi tiếp",
    leave: "Rời phòng",
    home: "Trang chủ",
    hand: "Bạn sẽ ra khỏi ván này. Nếu quay lại, bạn chơi từ ván sau.",
    out: "Thứ hạng của bạn trong ván này vẫn giữ nguyên. Nếu quay lại, bạn chơi từ ván sau.",
    closes: "Không còn ai khác nên phòng sẽ đóng.",
  };
  const alone = { players: [player(0), player(1, { bot: true, difficulty: "easy" as const })] };
  it.each([
    ["en", EN_LEAVE, "hand", {}],
    ["vi", VI_LEAVE, "hand", {}],
    ["en", EN_LEAVE, "out", { hand: [], finishOrder: [0], whoseTurn: 1 }],
    ["vi", VI_LEAVE, "out", { hand: [], finishOrder: [0], whoseTurn: 1 }],
    ["en", EN_LEAVE, "closes", alone],
    ["vi", VI_LEAVE, "closes", alone],
  ] as const)("asks before leaving a game (%s, %#)", (lang, text, reason, over) => {
    const leave = vi.fn();
    show(<Table {...props(view(over as Partial<StateView>))} leave={leave} />, lang);
    const home = screen.getByRole("button", { name: text.home });
    fireEvent.click(home);
    const dialog = screen.getByRole("dialog", { name: text.title });
    expect(within(dialog).getByText(text[reason])).toBeTruthy();
    const [stay, go] = within(dialog).getAllByRole("button") as [HTMLElement, HTMLElement];
    expect([stay.textContent, go.textContent]).toEqual([text.stay, text.leave]);
    expect(document.activeElement).toBe(stay);
    fireEvent.click(stay);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(home);
    expect(leave).not.toHaveBeenCalled();
    fireEvent.click(home);
    fireEvent.click(screen.getByRole("button", { name: text.leave }));
    expect(leave).toHaveBeenCalledOnce();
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
  const props = (v: StateView) => ({
    view: v,
    error: null,
    again: vi.fn(),
    code: "ABCDE",
    pickBot: vi.fn(),
    leave: vi.fn(),
    addBot: vi.fn(),
  });

  it("lists the finish order 1st to 4th", () => {
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(done())} />);
    const rows = [...document.querySelectorAll(".podium-row")];
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("1stP2"),
      expect.stringContaining("2ndP0"),
      expect.stringContaining("3rdP3"),
      expect.stringContaining("4thP1"),
    ]);
    expect(within(rows[1] as HTMLElement).getByText("You")).toBeTruthy();
  });

  it("labels places in Vietnamese", () => {
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(done())} />, "vi");
    expect(screen.getByText("Nhất")).toBeTruthy();
    expect(screen.getByText("Bét")).toBeTruthy();
  });

  it("lets only the host play again", () => {
    const host = props(done());
    const { unmount } = show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...host} />);
    fireEvent.click(screen.getByRole("button", { name: "Play Again" }));
    expect(host.again).toHaveBeenCalled();
    unmount();

    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(done({ seat: 1 }))} />);
    expect(screen.queryByRole("button", { name: "Play Again" })).toBeNull();
    expect(screen.getByText("Waiting for the host to start the next game…")).toBeTruthy();
  });

  it.each([
    ["en", "Left", /cards? left/],
    ["vi", "Đã rời", /còn \d+ lá/],
  ] as const)("does not say how many cards a player had who left (%s)", (lang, left, cards) => {
    const players = [player(0, { cardCount: 0 }), player(1, { left: true, cardCount: 0 })];
    const v = done({ players, finishOrder: [0, 1] });
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(v)} />, lang);
    const [mine, theirs] = [...document.querySelectorAll(".podium-row")];
    expect(theirs?.textContent).toContain(left);
    expect(theirs?.textContent).not.toMatch(cards);
    expect(mine?.textContent).toMatch(cards);
  });

  const TEXT = {
    en: {
      again: "Play Again",
      add: "Add Bot",
      easy: "Easy",
      need: "Add a bot to play again.",
      next: "Next game: P0, Bot 1",
    },
    vi: {
      again: "Chơi lại",
      add: "Thêm bot",
      easy: "Dễ",
      need: "Thêm bot để chơi lại.",
      next: "Ván sau: P0, Bot 1",
    },
  };
  it.each(["en", "vi"] as const)(
    "asks the host for a bot when nobody else is left (%s)",
    (lang) => {
      const text = TEXT[lang];
      const players = [player(0), player(1, { left: true, cardCount: 0 })];
      const p = props(done({ players, finishOrder: [0, 1] }));
      const { unmount } = show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...p} />, lang);
      const again = screen.getByRole("button", { name: text.again }) as HTMLButtonElement;
      expect(again.disabled).toBe(true);
      expect(screen.getByText(text.need)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: text.add }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: text.easy }));
      expect(p.addBot).toHaveBeenCalledWith("easy");
      unmount();

      const added = [...players, player(2, { name: "Bot 1", bot: true, difficulty: "easy" })];
      const v = done({ players: added, finishOrder: [0, 1] });
      show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(v)} />, lang);
      expect((screen.getByRole("button", { name: text.again }) as HTMLButtonElement).disabled).toBe(
        false,
      );
      expect(screen.queryByText(text.need)).toBeNull();
      expect(screen.getByText(text.next)).toBeTruthy();
      expect(document.querySelectorAll(".podium-row")).toHaveLength(2);
    },
  );

  it("offers a bot only to the host and only while a seat is free", () => {
    const v = done();
    const { unmount } = show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(v)} />);
    expect(screen.queryByRole("button", { name: "Add Bot" })).toBeNull();
    expect(screen.queryByText(/Next game/)).toBeNull();
    unmount();
    const players = [0, 1, 2, 3].map((s) => player(s, { left: s === 3 }));
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props({ ...v, players, seat: 1 })} />);
    expect(screen.queryByRole("button", { name: "Add Bot" })).toBeNull();
    expect(screen.getByText("Next game: P0, P1, P2")).toBeTruthy();
  });

  it("leaves, and marks players who already left", () => {
    const left = done({ players: [0, 1, 2, 3].map((s) => player(s, { left: s === 2 })) });
    const p = props(left);
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...p} />);
    expect(screen.getByText("Left")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(p.leave).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Your seat will be free.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Leave" }));
    expect(p.leave).toHaveBeenCalledOnce();
  });

  it("shows each bot's level, in both languages", () => {
    const players = [player(0), player(1, { bot: true, difficulty: "hard" })];
    const v = done({ finishOrder: [1, 0], players });
    const { unmount } = show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(v)} />);
    expect(screen.getByText("Bot · Hard")).toBeTruthy();
    unmount();
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(v)} />, "vi");
    expect(screen.getByText("Bot · Khó")).toBeTruthy();
  });

  it("opens the same dialog from Home, and says the room closes for the last human", () => {
    const players = [0, 1, 2, 3].map((s) => player(s, { bot: s === 1 || s === 2, left: s === 3 }));
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(done({ players }))} />);
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    expect(screen.getByText("Nobody else is here, so the room will close.")).toBeTruthy();
  });

  it.each([
    { order: [0, 1, 2, 3], en: "Congratulations, you won!", vi: "Chúc mừng, bạn về nhất!" },
    { order: [1, 0, 2, 3], en: "So close to first!", vi: "Suýt nữa là về nhất!" },
    {
      order: [1, 2, 0, 3],
      en: "Good fight. Keep climbing!",
      vi: "Đánh tốt lắm, cố thêm chút nữa!",
    },
    { order: [1, 2, 3, 0], en: "The next game is yours!", vi: "Ván sau là của bạn!" },
    { order: [1, 2, 0], en: "The next game is yours!", vi: "Ván sau là của bạn!" },
    { order: [1, 0], en: "The next game is yours!", vi: "Ván sau là của bạn!" },
  ])("has a message for finishing in $order", ({ order, en, vi: vietnamese }) => {
    const v = done({ finishOrder: order, players: [...order].sort().map((s) => player(s)) });
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(v)} />);
    expect(screen.getByText(en)).toBeTruthy();
    show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(v)} />, "vi");
    expect(screen.getByText(vietnamese)).toBeTruthy();
  });

  describe("confetti", () => {
    const confetti = () => document.querySelector(".confetti");
    const won = done({ finishOrder: [0, 1, 2, 3] });

    it("shows for the winner, once per game", () => {
      const first = show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(won)} />);
      expect(confetti()).toBeTruthy();
      first.unmount();
      const reload = show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(won)} />);
      expect(confetti()).toBeNull();
      reload.unmount();
      show(
        <Results setTimer={vi.fn()} setMatch={vi.fn()} {...props({ ...won, gameId: "room:2" })} />,
      );
      expect(confetti()).toBeTruthy();
    });

    it("lasts 6 seconds, fading out in the last one, and lets clicks through", () => {
      vi.useFakeTimers();
      try {
        const p = props(won);
        show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...p} />);
        expect(confetti()?.classList.contains("confetti")).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "Play Again" }));
        expect(p.again).toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(5900));
        expect(confetti()).toBeTruthy();
        act(() => vi.advanceTimersByTime(100));
        expect(confetti()).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("never shows for the other places", () => {
      show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props({ ...won, seat: 1 })} />);
      expect(confetti()).toBeNull();
    });

    it("scales the headline in for 1st place only", () => {
      const headline = () => document.querySelector(".result-message") as HTMLElement;
      const first = show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(won)} />);
      expect(headline().hasAttribute("data-celebrate")).toBe(true);
      first.unmount();
      show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props({ ...won, seat: 1 })} />);
      expect(headline().hasAttribute("data-celebrate")).toBe(false);
    });

    it("has no confetti and no headline animation with prefers-reduced-motion", () => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
      }));
      show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(won)} />);
      expect(confetti()).toBeNull();
      expect(document.querySelector(".result-message")?.hasAttribute("data-celebrate")).toBe(false);
    });

    it("still shows when sessionStorage throws", () => {
      const blocked = () => {
        throw new Error("blocked");
      };
      vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked, clear: () => {} });
      show(<Results setTimer={vi.fn()} setMatch={vi.fn()} {...props(won)} />);
      expect(confetti()).toBeTruthy();
    });
  });

  it("shows my stats, cards left and the room scoreboard, best first", () => {
    const players = [
      player(0, { cardCount: 0, score: 1 }),
      player(1, { cardCount: 5, score: -3 }),
      player(2, { cardCount: 0, score: 3 }),
      player(3, { cardCount: 0, score: -1 }),
    ];
    show(
      <Results
        setTimer={vi.fn()}
        setMatch={vi.fn()}
        {...props(done({ players, myStats: { roundsWon: 4, chops: 1 } }))}
      />,
    );
    expect(screen.getByText("Rounds won").parentElement?.textContent).toBe("Rounds won4");
    expect(screen.getByText("Chops made").parentElement?.textContent).toBe("Chops made1");
    const rows = [...document.querySelectorAll(".podium-row")].map((r) => r.textContent);
    expect(rows[3]).toContain("5 cards left");
    expect(rows[0]).toContain("0 cards left");
    const board = screen.getByRole("list", { name: "Room scoreboard" });
    expect(
      within(board)
        .getAllByRole("listitem")
        .map((r) => r.textContent),
    ).toEqual(["P2+3", "P0+1", "P3−1", "P1−3"]);
    expect(screen.getByText("Just for fun — no prizes")).toBeTruthy();
  });
});
