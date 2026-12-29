import type { EventStore } from "./db/eventStore";
import { replayProgress } from "./game/events";
import { createRoom, IDLE_MS, type RoomRegistry } from "./rooms";

/**
 * Rebuilds the rooms that were active before a restart by replaying their event logs. Nobody is
 * connected yet, so every human seat shows as disconnected until its player rejoins.
 */
export async function recoverRooms(
  store: EventStore,
  rooms: RoomRegistry,
  now: number,
): Promise<void> {
  for (const game of await store.recoverable(new Date(now - IDLE_MS))) {
    const abandon = () =>
      store.append(game.gameId, game.nextSeq, { type: "GameAbandoned", payload: {} });

    if (now - game.lastActivity >= IDLE_MS) {
      await abandon();
      continue;
    }
    const events = await store.load(game.gameId);
    let progress: ReturnType<typeof replayProgress>;
    try {
      progress = replayProgress(events);
    } catch (err) {
      // One broken log must not keep the other rooms from coming back.
      console.error(`[recovery] cannot replay game ${game.gameId}`, err);
      continue;
    }
    // Every human left, so nobody holds a token that could open this room again.
    if (progress.state.players.every((p) => p.bot || p.left)) {
      await abandon();
      continue;
    }
    rooms.add(
      createRoom({
        gameId: game.gameId,
        code: game.roomCode,
        ...progress,
        nextSeq: events.length,
        now: game.lastActivity,
      }),
    );
  }
}
