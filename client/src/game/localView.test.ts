import { card, startLaterGame, type Card } from "@tien-len/rules";
import { expect, it } from "vitest";
import { advanceLocal, localView, type LocalAction, type LocalGame } from "./localView";

const cards = (text: string): Card[] => text.split(" ").map(card);
const pass: LocalAction = { type: "pass" };
const play = (text: string): LocalAction => ({ type: "play", cards: cards(text) });

it("keeps the earlier plays of the round, like the server, until the round ends", () => {
  const hands = ["3S 9S KS", "4S JS AS"].map(cards);
  let local: LocalGame = { game: startLaterGame(hands, [0, 1]), tableIsChop: false, round: [] };
  const rounds = [play("3S"), play("JS"), play("KS"), pass, play("9S")].map((action) => {
    const after = advanceLocal(local, action);
    if (!after) throw new Error("rejected");
    local = after;
    return localView(local, "Me").round;
  });
  expect(rounds).toEqual([[], [cards("3S")], [cards("3S"), cards("JS")], [], []]);
});
