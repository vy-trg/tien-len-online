import { randomInt } from "node:crypto";
import { shuffle as shuffleWith, type RandomInt } from "@tien-len/rules";

export type { RandomInt };

export const cryptoRandomInt: RandomInt = (maxExclusive) => randomInt(maxExclusive);

export const shuffle = <T>(items: readonly T[], rand: RandomInt = cryptoRandomInt): T[] =>
  shuffleWith(items, rand);
