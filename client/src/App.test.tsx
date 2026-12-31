import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { createStore } from "./net/store";
import type { StateView } from "./protocol";
import { FakeSocket } from "./testing/fakeSocket";
import { viewOf, waitingViewOf } from "./testing/view";

const lobbyView: StateView = {
  phase: "lobby",
  gameId: "room:0",
  seat: 0,
  host: 0,
  players: [
    { seat: 0, name: "An", cardCount: 0, bot: false, difficulty: null, left: false, score: 0 },
  ],
  hand: [],
  table: null,
  round: [],
  whoseTurn: null,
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
};

function setup() {
  const socket = new FakeSocket();
  const store = createStore(socket);
  render(<App store={store} bannerDelayMs={0} />);
  act(() => socket.connectNow());
  return { socket, store };
}

afterEach(() => vi.useRealTimers());

describe("App", () => {
  it("starts on Home, goes to the lobby after creating a room, and back after leaving", async () => {
    const { socket } = setup();
    socket.answers["room:create"] = { ok: true, code: "ABCDE", seat: 0, seatToken: "t" };
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "An" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Room" }));
    await waitFor(() => expect(localStorage.getItem("tienlen.session")).toContain("ABCDE"));
    act(() => socket.fire("state", lobbyView));
    expect(screen.getByTestId("room-code").textContent).toBe("ABCDE");

    fireEvent.click(screen.getByRole("button", { name: "Leave Room" }));
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Create Room" })).toBeTruthy());
    expect(localStorage.getItem("tienlen.session")).toBeNull();
  });

  it("shows a Reconnecting banner while the connection is down and rejoins when it returns", async () => {
    const { socket } = setup();
    socket.answers["room:create"] = { ok: true, code: "ABCDE", seat: 0, seatToken: "t" };
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "An" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Room" }));
    await waitFor(() => expect(localStorage.getItem("tienlen.session")).toBeTruthy());
    act(() => socket.fire("state", lobbyView));
    expect(screen.queryByText("Reconnecting…")).toBeNull();

    act(() => socket.dropNow());
    await waitFor(() => expect(screen.getByText("Reconnecting…")).toBeTruthy());
    expect(screen.getByTestId("room-code")).toBeTruthy();

    act(() => socket.connectNow());
    await waitFor(() => expect(screen.queryByText("Reconnecting…")).toBeNull());
    await waitFor(() => expect(screen.getByText("Reconnected")).toBeTruthy());
    expect(socket.eventsOf("room:rejoin")[0]?.payload).toEqual({ code: "ABCDE", seatToken: "t" });
  });

  describe("quick rules in a room", () => {
    const playing: StateView = {
      ...lobbyView,
      phase: "playing",
      gameId: "room:1",
      players: [0, 1].map((seat) => ({
        seat,
        name: `P${seat}`,
        cardCount: 2,
        bot: false,
        difficulty: null,
        left: false,
        score: 0,
      })),
      hand: [
        { rank: 5, suit: 0 },
        { rank: 9, suit: 1 },
      ],
      whoseTurn: 1,
    };
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

    async function seated(first: StateView) {
      localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
      const { socket } = setup();
      await act(async () => socket.fire("state", first));
      return socket;
    }

    it("the game goes on behind the sheet: selection, socket and seat are untouched", async () => {
      const socket = await seated(playing);
      press("5 of spades");
      const sent = socket.emitted.length;
      press("Rules");
      expect(screen.getByRole("dialog", { name: "Rules" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Read the full rules" })).toBeNull();

      const played: StateView = {
        ...playing,
        table: { seat: 1, cards: [{ rank: 4, suit: 2 }], chop: false },
        whoseTurn: 0,
      };
      act(() => socket.fire("state", played));
      expect(screen.getByRole("img", { name: "4 of diamonds" })).toBeTruthy();
      press("Back to the game");
      expect(screen.queryByRole("dialog")).toBeNull();
      const five = screen.getByRole("button", { name: "5 of spades" });
      expect(five.getAttribute("aria-pressed")).toBe("true");
      expect(socket.emitted).toHaveLength(sent);
      expect(socket.disconnectCalls).toBe(0);
    });

    it("the full rules keep the seat, lead back to the lobby, and give way to a new game", async () => {
      const socket = await seated(lobbyView);
      const sent = socket.emitted.length;
      const open = () => {
        press("Rules");
        press("Read the full rules");
        expect(screen.getByRole("heading", { level: 1, name: "How to play" })).toBeTruthy();
      };
      open();
      // The tutorial would leave the room.
      expect(screen.queryByRole("button", { name: "Learn with a tutorial" })).toBeNull();
      press("Back to the room");
      expect(screen.getByTestId("room-code")).toBeTruthy();
      open();
      act(() => socket.fire("state", playing));
      expect(screen.getByRole("group", { name: "Your hand" })).toBeTruthy();
      act(() =>
        socket.fire("state", {
          ...playing,
          phase: "finished",
          whoseTurn: null,
          finishOrder: [1, 0],
        }),
      );
      expect(screen.getByText("Game Over")).toBeTruthy();
      expect(socket.emitted).toHaveLength(sent);
      expect(socket.disconnectCalls).toBe(0);
    });
  });

  it("offers a manual reconnect when the seat was opened somewhere else", () => {
    const { socket } = setup();
    act(() => socket.dropNow("io server disconnect"));
    expect(screen.getByText("This seat is open in another tab or window.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reconnect here" }));
    expect(socket.connectCalls).toBe(1);
  });

  it("returns to Home with a notice when the saved room is gone", async () => {
    localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "old" }));
    const socket = new FakeSocket();
    socket.answers["room:rejoin"] = { ok: false, code: "ROOM_NOT_FOUND" };
    render(<App store={createStore(socket)} bannerDelayMs={0} />);
    expect(screen.getByText("Loading…")).toBeTruthy();
    act(() => socket.connectNow());
    await waitFor(() =>
      expect(screen.getByText("Your previous room is no longer available.")).toBeTruthy(),
    );
  });

  it.each([
    ["en", "Reconnecting…", "Waking up the server, this can take a minute"],
    ["vi", "Đang kết nối lại…", "Đang đánh thức server, có thể mất khoảng một phút"],
  ])("explains a cold start after 3 seconds of connecting (%s)", async (lang, soon, late) => {
    vi.useFakeTimers();
    localStorage.setItem("tienlen.lang", lang);
    localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
    const socket = new FakeSocket();
    render(<App store={createStore(socket)} bannerDelayMs={0} />);
    await act(() => vi.advanceTimersByTimeAsync(2900));
    expect(screen.getByText(soon)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByText(late)).toBeTruthy();
    await act(async () => socket.connectNow());
    expect(screen.queryByText(late)).toBeNull();
  });

  it("shows Reconnecting while the server is up but not serving rooms yet", async () => {
    vi.useFakeTimers();
    localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
    const socket = new FakeSocket();
    socket.answers["room:rejoin"] = { ok: false, code: "SERVER_STARTING" };
    render(<App store={createStore(socket)} bannerDelayMs={0} />);
    await act(async () => socket.connectNow());
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText("Reconnecting…")).toBeTruthy();
    socket.answers["room:rejoin"] = { ok: true, seat: 0 };
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.queryByText("Reconnecting…")).toBeNull();
  });

  it("waits for the next game, reads the full rules, and is dealt in", () => {
    localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
    history.replaceState(null, "", "/?room=ABCDE");
    const { socket } = setup();
    act(() => socket.fire("waiting", waitingViewOf()));
    expect(location.search).toBe("");
    expect(screen.getByText("You're in room ABCDE")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Read the rules" }));
    fireEvent.click(screen.getByRole("button", { name: "Read the full rules" }));
    expect(screen.queryByText("You're in room ABCDE")).toBeNull();
    act(() => socket.fire("waiting", waitingViewOf({ phase: "finished" })));
    expect(screen.getByText("The host can start the next game now.")).toBeTruthy();
    act(() => socket.fire("state", viewOf({ gameId: "room:2" })));
    expect(screen.getByRole("button", { name: "Pass" })).toBeTruthy();
  });

  it.each([
    [false, "Bo joined and plays from the next game."],
    [true, "Bo is back."],
  ])("tells the table and the results who came in (back: %s)", (back, text) => {
    localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
    const { socket } = setup();
    act(() => socket.fire("state", viewOf()));
    act(() => socket.fire("player:joined", { name: "Bo", back }));
    expect(screen.getByText(text).closest(".message")).toBeTruthy();
    act(() =>
      socket.fire(
        "state",
        viewOf({ gameId: "room:2", phase: "finished", finishOrder: [0, 1, 2, 3] }),
      ),
    );
    expect(screen.getByText(text).parentElement!.className).toContain("results");
  });

  describe("from an invite link", () => {
    beforeEach(() => history.replaceState(null, "", "/?room=ABCDE&x=1"));
    afterEach(() => history.replaceState(null, "", "/"));
    const button = (name: string) => screen.getByRole("button", { name });
    const typeName = () =>
      fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "An" } });

    it("after a failed join, Create my own room clears the error and ?room", async () => {
      const { socket } = setup();
      socket.answers["room:join"] = { ok: false, code: "ROOM_FULL" };
      typeName();
      fireEvent.click(button("Join Room"));
      await waitFor(() => expect(screen.getByText("This room is full.")).toBeTruthy());
      expect(screen.getByText("You're invited to room ABCDE")).toBeTruthy();

      fireEvent.click(button("Create my own room instead"));
      expect(location.search).toBe("?x=1");
      expect(screen.queryByText("This room is full.")).toBeNull();
      expect(button("Create Room")).toBeTruthy();
    });

    it("Create my own room gives up a join that is still connecting", async () => {
      const socket = new FakeSocket();
      render(<App store={createStore(socket)} bannerDelayMs={0} />);
      typeName();
      fireEvent.click(button("Join Room"));
      fireEvent.click(button("Create my own room instead"));
      await act(async () => socket.connectNow());
      expect(socket.eventsOf("room:join")).toHaveLength(0);
    });

    const invited = () => screen.queryByText("You're invited to room ABCDE");

    it("a failed join keeps the invitation, and a successful one removes it from the URL", async () => {
      const { socket } = setup();
      socket.answers["room:join"] = { ok: false, code: "ROOM_FULL" };
      typeName();
      fireEvent.click(button("Join Room"));
      await waitFor(() => expect(screen.getByText("This room is full.")).toBeTruthy());
      expect(location.search).toBe("?room=ABCDE&x=1");
      expect(invited()).toBeTruthy();

      socket.answers["room:join"] = { ok: true, seat: 1, seatToken: "t" };
      fireEvent.click(button("Join Room"));
      act(() => socket.connectNow()); // the failed join closed the socket
      await waitFor(() => expect(location.search).toBe("?x=1"));

      act(() => socket.fire("state", lobbyView));
      fireEvent.click(button("Leave Room"));
      fireEvent.click(button("Leave"));
      await waitFor(() => expect(button("Create Room")).toBeTruthy());
      expect(invited()).toBeNull();
      expect((screen.getByLabelText("Room code") as HTMLInputElement).value).toBe("");
    });

    it("a refresh after joining still takes back the same seat", async () => {
      const { socket } = setup();
      socket.answers["room:join"] = { ok: true, seat: 1, seatToken: "t" };
      typeName();
      fireEvent.click(button("Join Room"));
      await waitFor(() => expect(location.search).toBe("?x=1"));
      cleanup();

      const reloaded = new FakeSocket();
      render(<App store={createStore(reloaded)} bannerDelayMs={0} />);
      act(() => reloaded.connectNow());
      expect(reloaded.eventsOf("room:rejoin")[0]?.payload).toEqual({
        code: "ABCDE",
        seatToken: "t",
      });
    });

    it("an invitation to the room you are already seated in is used up", async () => {
      localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
      const { socket } = setup();
      act(() => socket.fire("state", lobbyView));
      expect(location.search).toBe("?x=1");
      fireEvent.click(button("Leave Room"));
      fireEvent.click(button("Leave"));
      await waitFor(() => expect(button("Create Room")).toBeTruthy());
      expect(invited()).toBeNull();
    });

    it("keeps the invitation while the server starts, and drops it once the seat is back", async () => {
      vi.useFakeTimers();
      history.replaceState(null, "", "/?room=abcde");
      localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
      const socket = new FakeSocket();
      socket.answers["room:rejoin"] = { ok: false, code: "SERVER_STARTING" };
      render(<App store={createStore(socket)} bannerDelayMs={0} />);
      await act(async () => socket.connectNow());
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(location.search).toBe("?room=abcde");

      socket.answers["room:rejoin"] = { ok: true, seat: 0 };
      await act(() => vi.advanceTimersByTimeAsync(2000));
      act(() => socket.fire("state", lobbyView));
      expect(location.search).toBe("");
      expect(socket.eventsOf("room:rejoin").at(-1)?.payload).toEqual({
        code: "ABCDE",
        seatToken: "t",
      });
    });

    it.each(["ROOM_NOT_FOUND", "INVALID_TOKEN"])(
      "keeps the invitation when the seat could not be restored (%s)",
      async (code) => {
        localStorage.setItem("tienlen.session", JSON.stringify({ code: "ABCDE", seatToken: "t" }));
        const socket = new FakeSocket();
        socket.answers["room:rejoin"] = { ok: false, code };
        render(<App store={createStore(socket)} bannerDelayMs={0} />);
        act(() => socket.connectNow());
        await waitFor(() => expect(invited()).toBeTruthy());
        expect(location.search).toBe("?room=ABCDE&x=1");
      },
    );

    it("an invitation opened while seated in another room is still there afterwards", async () => {
      localStorage.setItem("tienlen.session", JSON.stringify({ code: "OTHER", seatToken: "t" }));
      const { socket } = setup();
      act(() => socket.fire("state", lobbyView));
      expect(location.search).toBe("?room=ABCDE&x=1");
      fireEvent.click(button("Leave Room"));
      fireEvent.click(button("Leave"));
      await waitFor(() => expect(invited()).toBeTruthy());
    });
  });
});
