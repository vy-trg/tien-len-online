import { describe, expect, test } from "vitest";
import { card, fullDeck } from "./cards";
import {
  applyAction,
  isGameOver,
  leaveGame,
  nobodyHasPlayed,
  nextSeat,
  startFirstGame,
  startLaterGame,
  type Action,
  type GameState,
} from "./round";

const hand = (text: string) => (text === "" ? [] : text.split(" ").map(card));
const hands = (...texts: string[]) => texts.map(hand);
const play = (seat: number, text: string): Action => ({ type: "play", seat, cards: hand(text) });
const pass = (seat: number): Action => ({ type: "pass", seat });

/** A mid-game state where `leader` leads freely (no required card). */
const game = (texts: string[], leader = 0): GameState => startLaterGame(hands(...texts), [leader]);

/** Applies actions in order and expects every one to be accepted. */
function run(state: GameState, ...actions: Action[]): GameState {
  return actions.reduce((s, a) => {
    const r = applyAction(s, a);
    if (!r.ok) throw new Error(`${JSON.stringify(a)} rejected: ${r.reason}`);
    return r.state;
  }, state);
}
const reason = (state: GameState, action: Action) => {
  const r = applyAction(state, action);
  return r.ok ? "OK" : r.reason;
};

describe("turn order is counter-clockwise: next seat = (seat - 1 + n) % n", () => {
  test.each([
    [0, 4, 3],
    [3, 4, 2],
    [1, 4, 0],
    [0, 3, 2],
    [0, 2, 1],
    [1, 2, 0],
  ])("seat %i of %i -> %i", (seat, n, expected) => {
    expect(nextSeat(seat, n)).toBe(expected);
  });

  test("plays go 0 -> 3 -> 2 -> 1", () => {
    const s0 = game(["3S 9H", "QS 4H", "KS 5H", "6S 7H"]);
    const s1 = run(s0, play(0, "3S"));
    expect(s1.whoseTurn).toBe(3);
    const s2 = run(s1, play(3, "6S"));
    expect(s2.whoseTurn).toBe(2);
    const s3 = run(s2, play(2, "KS"));
    expect(s3.whoseTurn).toBe(1);
  });
});

describe("errors are returned, not thrown", () => {
  const s = game(["3S 3C 9H", "4S QH", "5S KH", "6S AH"]);

  test.each([
    ["NOT_YOUR_TURN", s, play(2, "5S")],
    ["NOT_YOUR_TURN", s, pass(1)],
    ["INVALID_COMBO", s, play(0, "3S 9H")],
    ["INVALID_COMBO", s, play(0, "")],
    ["CARDS_NOT_IN_HAND", s, play(0, "4S")],
    ["CARDS_NOT_IN_HAND", s, play(0, "3S 3S")], // same card twice
    ["CANNOT_PASS_WHEN_LEADING", s, pass(0)],
  ])("%s", (expected, state, action) => {
    expect(applyAction(state, action)).toEqual({ ok: false, reason: expected });
  });

  test("DOES_NOT_BEAT", () => {
    const after = run(s, play(0, "9H"));
    expect(reason(after, play(3, "6S"))).toBe("DOES_NOT_BEAT");
  });

  test("a play that must match type is rejected", () => {
    const st = game(["3S 3C", "4S 4C", "5S", "6S"]);
    const after = run(st, play(0, "3S 3C"));
    expect(reason(after, play(3, "6S"))).toBe("DOES_NOT_BEAT");
  });

  test("the input state is never mutated", () => {
    const before = JSON.parse(JSON.stringify(s)) as typeof s;
    applyAction(s, play(0, "3S"));
    applyAction(s, play(0, "4S"));
    expect(s).toEqual(before);
  });
});

describe("first game: lowest card leads and must be included", () => {
  test.each([
    ["4 players", ["4S 5S", "3S 9S 9C", "3C 7D", "3D 2H"], { leader: 1, required: "3S" }],
    ["3 players", ["4S 5S", "3D 9S", "3C 7D"], { leader: 2, required: "3C" }],
    ["2 players", ["6S 9S", "5D 2H"], { leader: 1, required: "5D" }],
  ])("%s", (_name, texts, { leader, required }) => {
    const s = startFirstGame(hands(...texts));
    expect(s.whoseTurn).toBe(leader);
    expect(s.requiredCard).toEqual(card(required));
    expect(s.isFirstGameFirstPlay).toBe(true);
    expect(s.seats).toBe(texts.length);

    const other = hand(texts[leader] as string).find((c) => c.rank !== card(required).rank);
    expect(
      reason(s, { type: "play", seat: leader, cards: [other as ReturnType<typeof card>] }),
    ).toBe("MUST_INCLUDE_REQUIRED_CARD");
    const ok = applyAction(s, play(leader, required));
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.state.requiredCard).toBeNull();
      expect(ok.state.isFirstGameFirstPlay).toBe(false);
    }
  });

  test("a rejected play keeps the requirement; a pair containing the card satisfies it", () => {
    const s = startFirstGame(hands("4S 5S", "3S 3C 9S", "6C 7D", "8D 2H"));
    expect(reason(s, play(1, "9S"))).toBe("MUST_INCLUDE_REQUIRED_CARD");
    expect(reason(s, play(0, "4S"))).toBe("NOT_YOUR_TURN");
    const r = applyAction(s, play(1, "3S 3C"));
    expect(r.ok).toBe(true);
  });

  test("the lowest card requirement only applies to the very first play", () => {
    const s = run(startFirstGame(hands("4S 5S", "3S 9S 9C", "6C 7D", "8D 2H")), play(1, "3S"));
    expect(s.whoseTurn).toBe(0);
    expect(reason(s, play(0, "4S"))).toBe("OK");
  });
});

describe("later games: previous winner leads freely", () => {
  test("winner leads with no required card", () => {
    const s = startLaterGame(hands("4S 5S", "3S 9S", "6C 7D", "8D 2H"), [2, 0, 3, 1]);
    expect(s.whoseTurn).toBe(2);
    expect(s.requiredCard).toBeNull();
    expect(s.isFirstGameFirstPlay).toBe(false);
    expect(reason(s, play(2, "7D"))).toBe("OK");
    expect(reason(s, play(1, "3S"))).toBe("NOT_YOUR_TURN");
  });
});

describe("passing locks you out until the round ends", () => {
  const start = () => game(["3S 9H", "4S QH", "5S KH", "6S 7H AH"]);

  test("passed player is skipped and cannot play", () => {
    const s = run(start(), play(0, "3S"), pass(3));
    expect(s.passed).toEqual([3]);
    expect(s.whoseTurn).toBe(2);
    expect(reason(s, play(3, "7H"))).toBe("PASSED_THIS_ROUND");
    expect(reason(s, pass(3))).toBe("PASSED_THIS_ROUND");
  });

  test("turn skips the passed player on later laps", () => {
    const s = run(start(), play(0, "9H"), pass(3), play(2, "KH"), pass(1));
    expect(s.whoseTurn).toBe(0); // seat 3 skipped
  });

  test("round ends when everyone else has passed; last player to play leads", () => {
    const s = run(start(), play(0, "3S"), pass(3), pass(2), pass(1));
    expect(s.whoseTurn).toBe(0);
    expect(s.table).toBeNull();
    expect(s.passed).toEqual([]);
    expect(reason(s, pass(0))).toBe("CANNOT_PASS_WHEN_LEADING");
    expect(reason(s, play(0, "9H"))).toBe("OK");
  });

  test("the round winner can lead a different combo type", () => {
    const s = run(game(["3S 3C 9H", "4S", "5S", "6S"]), play(0, "3S"), pass(3), pass(2), pass(1));
    expect(reason(s, play(0, "3C"))).toBe("OK");
  });

  test("round ends when the last player to play lets all others pass after a lap", () => {
    const s = run(start(), play(0, "9H"), pass(3), play(2, "KH"), pass(1), pass(0));
    expect(s.whoseTurn).toBe(2);
    expect(s.table).toBeNull();
    expect(s.passed).toEqual([]);
  });

  test("a new round clears the lock-out", () => {
    const s = run(start(), play(0, "3S"), pass(3), pass(2), pass(1), play(0, "9H"));
    expect(s.whoseTurn).toBe(3);
    expect(reason(s, play(3, "AH"))).toBe("OK");
  });
});

describe("chops and the pass lock", () => {
  test("a player who passed cannot chop", () => {
    const s = run(game(["2S 4S", "3C", "5C", "5S 5C 5D 5H"]), play(0, "2S"), pass(3));
    expect(reason(s, play(3, "5S 5C 5D 5H"))).toBe("PASSED_THIS_ROUND");
  });

  test("chop of a single 2 is accepted", () => {
    const s = run(game(["2S 4S", "3C", "5C", "5S 5C 5D 5H 9S"]), play(0, "2S"));
    const r = applyAction(s, play(3, "5S 5C 5D 5H"));
    expect(r.ok).toBe(true);
  });

  test("four of a kind cannot beat a pair of 2s", () => {
    const s = run(game(["2S 2C 4S", "3C", "5C", "5S 5C 5D 5H"]), play(0, "2S 2C"));
    expect(reason(s, play(3, "5S 5C 5D 5H"))).toBe("DOES_NOT_BEAT");
  });
});

describe("finishing", () => {
  test("empty hand records the place and the seat is skipped afterwards", () => {
    const s0 = game(["3S", "10S JS", "8S 9S", "6S 7S"]);
    const s1 = run(s0, play(0, "3S"));
    expect(s1.finished).toEqual([0]);
    const s2 = run(s1, play(3, "6S"), play(2, "8S"), play(1, "10S"));
    expect(s2.whoseTurn).toBe(3); // seat 0 has finished, so it is skipped
    expect(reason(s2, play(0, "3S"))).toBe("NOT_YOUR_TURN");
  });

  test("round ends and the next seat with cards leads when the last player to play finished", () => {
    const s = run(
      game(["KS", "4S 8H", "5S 9H", "6S 7H"]),
      play(0, "KS"),
      pass(3),
      pass(2),
      pass(1),
    );
    expect(s.finished).toEqual([0]);
    expect(s.table).toBeNull();
    expect(s.whoseTurn).toBe(3);
  });

  test("a finished player's last play still has to be beaten by the others", () => {
    const s = run(game(["KS", "4S 8H", "5S AH", "6S 7H"]), play(0, "KS"), pass(3));
    expect(s.whoseTurn).toBe(2);
    expect(reason(s, play(2, "5S"))).toBe("DOES_NOT_BEAT");
    expect(reason(s, play(2, "AH"))).toBe("OK");
  });

  test("the game ends when one player is left, who is placed last", () => {
    const s = run(game(["3S", "7S", "5S 6S"]), play(0, "3S"), play(2, "5S"), play(1, "7S"));
    expect(s.finished).toEqual([0, 1, 2]);
    expect(isGameOver(s)).toBe(true);
    expect(reason(s, play(2, "6S"))).toBe("NOT_YOUR_TURN");
    expect(reason(s, pass(2))).toBe("NOT_YOUR_TURN");
  });

  test("4 players finish in order 1st to 4th", () => {
    const s = run(
      game(["3S", "10S", "8S", "6S 9S"]),
      play(0, "3S"),
      play(3, "6S"),
      play(2, "8S"),
      play(1, "10S"),
    );
    expect(s.finished).toEqual([0, 2, 1, 3]);
    expect(isGameOver(s)).toBe(true);
  });
});

describe("nobodyHasPlayed", () => {
  const deck = fullDeck();
  const dealt = [0, 1, 2].map((seat) => deck.slice(seat * 13, (seat + 1) * 13));
  const start = startLaterGame(dealt, [0, 1, 2]);
  const lead: Action = { type: "play", seat: 0, cards: dealt[0]!.slice(0, 1) };

  test("is true until the first play, also when someone left before it", () => {
    expect(nobodyHasPlayed(start)).toBe(true);
    expect(nobodyHasPlayed(leaveGame(start, 0))).toBe(true);
    expect(nobodyHasPlayed(run(start, lead))).toBe(false);
  });

  test("stays false when the only one who played leaves and a new round starts", () => {
    const next = run(leaveGame(run(start, lead), 0), pass(2), pass(1));
    expect(next.table).toBeNull();
    expect(nobodyHasPlayed(next)).toBe(false);
  });
});
