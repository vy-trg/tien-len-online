import type { RejectReason } from "@tien-len/rules";

export type ErrorCode =
  | RejectReason
  | "INVALID_PAYLOAD"
  | "RATE_LIMITED"
  | "ROOM_NOT_FOUND"
  | "ROOM_FULL"
  | "GAME_ALREADY_STARTED"
  | "GAME_NOT_PLAYING"
  | "NOT_HOST"
  | "NOT_ENOUGH_PLAYERS"
  | "NOT_IN_ROOM"
  | "ALREADY_IN_ROOM"
  | "CONFLICT"
  | "DB_ERROR";
