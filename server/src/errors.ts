import { REJECT_REASONS } from "@tien-len/rules";

const SERVER_ERROR_CODES = [
  "INVALID_PAYLOAD",
  "RATE_LIMITED",
  "ROOM_NOT_FOUND",
  "ROOM_FULL",
  "GAME_ALREADY_STARTED",
  "GAME_NOT_PLAYING",
  "GAME_NOT_FINISHED",
  "NOT_HOST",
  "TURN_OVER",
  "GAME_PAUSED",
  "PAUSE_LIMIT",
  "PAUSE_NOT_ALLOWED",
  "NOT_YOUR_PAUSE",
  "NOT_ENOUGH_PLAYERS",
  /** That bot, or the player who should get its seat, is not there any more. */
  "CANNOT_REPLACE",
  "NOT_IN_ROOM",
  "ALREADY_IN_ROOM",
  "INVALID_TOKEN",
  "CONFLICT",
  "DB_ERROR",
  /** This instance does not serve rooms (yet). The seat is safe; try again in a moment. */
  "SERVER_STARTING",
] as const;

/** Every code the server can send, including the rules' reject reasons. */
export const ERROR_CODES = [...REJECT_REASONS, ...SERVER_ERROR_CODES] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
