import { randomInt } from "node:crypto";
import type { RandomInt } from "./shuffle";

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const LENGTH = 5;
const MAX_ATTEMPTS = 100;

export function generateRoomCode(
  isTaken: (code: string) => boolean,
  rand: RandomInt = (n) => randomInt(n),
): string {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let code = "";
    for (let i = 0; i < LENGTH; i++) code += ROOM_CODE_ALPHABET[rand(ROOM_CODE_ALPHABET.length)];
    if (!isTaken(code)) return code;
  }
  throw new Error("Could not generate a free room code");
}
