import { fullDeck } from "@tien-len/rules";
import { describe, expect, it } from "vitest";
import { cardFile } from "../client/src/game/hand";
import { cardTargets } from "./fetch-cards";

describe("fetch-cards targets", () => {
  const targets = cardTargets();

  it("covers the 52 cards exactly once", () => {
    expect(targets).toHaveLength(52);
    expect(new Set(targets.map((t) => t.file)).size).toBe(52);
    expect(new Set(targets.map((t) => t.title)).size).toBe(52);
  });

  it("names Commons files English_pattern_<rank>_of_<suit>.svg", () => {
    const titles = targets.map((t) => t.title);
    expect(titles).toContain("English_pattern_ace_of_spades.svg");
    expect(titles).toContain("English_pattern_2_of_clubs.svg");
    expect(titles).toContain("English_pattern_10_of_hearts.svg");
    expect(titles).toContain("English_pattern_jack_of_diamonds.svg");
    expect(titles).toContain("English_pattern_queen_of_hearts.svg");
    expect(titles).toContain("English_pattern_king_of_spades.svg");
  });

  it("saves files under the names the client asks for", () => {
    const saved = new Set(targets.map((t) => `/cards/${t.file}`));
    for (const card of fullDeck()) expect(saved.has(cardFile(card))).toBe(true);
  });
});
