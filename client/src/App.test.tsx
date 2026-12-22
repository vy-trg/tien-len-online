import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { createStore } from "./net/store";
import type { StateView } from "./protocol";
import { FakeSocket } from "./testing/fakeSocket";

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
  whoseTurn: null,
  passed: [],
  disconnected: [],
  finishOrder: [],
  requiredCard: null,
  myStats: null,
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
});
