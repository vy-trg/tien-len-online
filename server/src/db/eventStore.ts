import type pg from "pg";
import type { EventType, GameEvent } from "../game/events";

export type AppendResult = { ok: true; nextSeq: number } | { ok: false; conflict: true };

const STATUS_AFTER: Partial<Record<EventType, "playing" | "finished">> = {
  GameStarted: "playing",
  GameFinished: "finished",
};

const UNIQUE_VIOLATION = "23505";

async function insertEvents(
  client: pg.PoolClient,
  gameId: string,
  firstSeq: number,
  events: readonly GameEvent[],
): Promise<void> {
  for (const [i, event] of events.entries()) {
    await client.query(
      "INSERT INTO game_events (game_id, seq, type, payload) VALUES ($1, $2, $3, $4)",
      [gameId, firstSeq + i, event.type, JSON.stringify(event.payload)],
    );
    const status = STATUS_AFTER[event.type];
    if (status) await client.query("UPDATE games SET status = $2 WHERE id = $1", [gameId, status]);
  }
}

async function inTransaction<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function createEventStore(pool: pg.Pool) {
  return {
    /** Inserts the game row (status lobby) and its first events in one transaction. */
    createGame(roomCode: string, events: readonly GameEvent[]): Promise<string> {
      return inTransaction(pool, async (c) => {
        const { rows } = await c.query<{ id: string }>(
          "INSERT INTO games (room_code, status) VALUES ($1, 'lobby') RETURNING id",
          [roomCode],
        );
        const gameId = (rows[0] as { id: string }).id;
        await insertEvents(c, gameId, 0, events);
        return gameId;
      });
    },

    /**
     * Writes `events` at seq expectedSeq, expectedSeq+1, ... atomically (and updates games.status).
     * Returns a conflict, writing nothing, if expectedSeq is not the next free seq.
     */
    async append(
      gameId: string,
      expectedSeq: number,
      events: GameEvent | readonly GameEvent[],
    ): Promise<AppendResult> {
      const list = Array.isArray(events) ? events : [events as GameEvent];
      try {
        return await inTransaction(pool, async (c): Promise<AppendResult> => {
          const { rows } = await c.query<{ next: number }>(
            "SELECT COALESCE(MAX(seq) + 1, 0)::int AS next FROM game_events WHERE game_id = $1",
            [gameId],
          );
          if ((rows[0] as { next: number }).next !== expectedSeq)
            return { ok: false, conflict: true };
          await insertEvents(c, gameId, expectedSeq, list);
          return { ok: true, nextSeq: expectedSeq + list.length };
        });
      } catch (err) {
        // A concurrent writer took the same seq between our check and our insert.
        if ((err as { code?: string }).code === UNIQUE_VIOLATION)
          return { ok: false, conflict: true };
        throw err;
      }
    },

    async load(gameId: string): Promise<GameEvent[]> {
      const { rows } = await pool.query<{ type: GameEvent["type"]; payload: GameEvent["payload"] }>(
        "SELECT type, payload FROM game_events WHERE game_id = $1 ORDER BY seq",
        [gameId],
      );
      return rows.map((r) => ({ type: r.type, payload: r.payload }) as GameEvent);
    },
  };
}

export type EventStore = ReturnType<typeof createEventStore>;
