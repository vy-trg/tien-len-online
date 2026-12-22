import { card, type Card, type ComboType } from "@tien-len/rules";

export interface Example {
  type: ComboType;
  cards: Card[];
}

const example = (type: ComboType, ...texts: string[]): Example => ({
  type,
  cards: texts.map(card),
});

export const COMBO_EXAMPLES: readonly Example[] = [
  example("single", "9C"),
  example("pair", "7S", "7H"),
  example("triple", "JS", "JC", "JD"),
  example("four", "5S", "5C", "5D", "5H"),
  example("straight", "4D", "5S", "6H", "7C"),
  example("doubleStraight", "8S", "8D", "9C", "9H", "10S", "10C"),
];

export const BEAT_EXAMPLES: readonly { on: Example; by: Example }[] = [
  { on: example("single", "9C"), by: example("single", "9D") },
  { on: example("pair", "8C", "8D"), by: example("pair", "8S", "8H") },
  { on: example("straight", "3S", "4H", "5D"), by: example("straight", "5S", "6C", "7S") },
];

/** `onIsChop`: the play being beaten was itself a chop, so this one stacks on it. */
export const CHOP_EXAMPLES: readonly { on: Example; by: Example; onIsChop: boolean }[] = [
  {
    on: example("single", "2H"),
    by: example("doubleStraight", "4S", "4C", "5D", "5H", "6S", "6D"),
    onIsChop: false,
  },
  {
    on: example("doubleStraight", "4S", "4C", "5D", "5H", "6S", "6D"),
    by: example("four", "9S", "9C", "9D", "9H"),
    onIsChop: true,
  },
  {
    on: example("pair", "2S", "2D"),
    by: example("doubleStraight", "7S", "7C", "8D", "8H", "9S", "9D", "10C", "10H"),
    onIsChop: false,
  },
];
