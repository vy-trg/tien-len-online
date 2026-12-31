// Types shared with the server. Type-only imports, so no server code ends up in the bundle.
export type { StateView, PlayerView, WaiterView, WaitingView } from "../../server/src/game/view";
export type { Difficulty, TurnSeconds } from "../../server/src/game/events";
export type { MatchTarget } from "../../server/src/game/match";
export type { ErrorCode } from "../../server/src/errors";
