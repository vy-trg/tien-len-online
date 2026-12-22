import pg from "pg";

/** A pool that survives dropped connections: without these listeners each one ends the process. */
export function createPool(connectionString: string, config: pg.PoolConfig = {}): pg.Pool {
  const pool = new pg.Pool({ connectionString, keepAlive: true, ...config });
  pool.on("error", (err) => console.error("[db] idle connection dropped:", err.message));
  // The pool only listens while a connection is idle. One that drops inside a transaction,
  // between two statements, would still be an uncaught "error"; its next query reports it.
  pool.on("connect", (client) => client.on("error", () => undefined));
  return pool;
}
