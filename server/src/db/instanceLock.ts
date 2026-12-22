import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

/** Any fixed number works, as long as it differs from the one migrate.ts uses. */
export const INSTANCE_LOCK_KEY = 727275;

export interface InstanceLockOptions {
  /** Must be a direct connection: a transaction pooler does not keep session locks. */
  connectionString: string;
  /** Stops waiting for the lock. */
  signal: AbortSignal;
  /** How often to try while another instance holds the lock. */
  retryMs?: number;
  /** How often to check that the lock is still ours. */
  checkMs?: number;
}

export interface InstanceLock {
  readonly held: boolean;
  /** Resolves when the lock is gone, whether it was released or its connection dropped. */
  readonly lost: Promise<void>;
  release(): Promise<void>;
}

/** Waits `ms`, or less if the signal fires. */
export const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  delay(ms, undefined, { signal }).catch(() => undefined);

/**
 * Waits until this process is the only one holding the lock, reconnecting for as long as it takes.
 * Postgres frees the lock when the connection ends, so a crashed server never blocks the next one.
 * Returns null if the signal fires first.
 */
export async function acquireInstanceLock(
  options: InstanceLockOptions,
): Promise<InstanceLock | null> {
  const { connectionString, signal, retryMs = 1000, checkMs = 5000 } = options;
  let lastError = "";
  while (!signal.aborted) {
    const client = new pg.Client({
      connectionString,
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
      keepAlive: true,
    });
    const gone = new Promise<void>((resolve) => {
      client.once("end", resolve);
      client.on("error", () => resolve());
    });
    try {
      await client.connect();
      while (!signal.aborted) {
        const { rows } = await client.query<{ ok: boolean }>(
          "SELECT pg_try_advisory_lock($1) AS ok",
          [INSTANCE_LOCK_KEY],
        );
        if (rows[0]?.ok) return hold(client, gone, checkMs);
        await pause(retryMs, signal);
      }
    } catch (err) {
      const message = (err as Error).message;
      if (message !== lastError) console.error(`[lock] cannot reach the database: ${message}`);
      lastError = message;
    }
    client.end().catch(() => undefined);
    await pause(retryMs, signal);
  }
  return null;
}

function hold(client: pg.Client, gone: Promise<void>, checkMs: number): InstanceLock {
  let held = true;
  let markLost!: () => void;
  const lost = new Promise<void>((resolve) => (markLost = resolve));
  const lose = () => {
    held = false;
    clearTimeout(timer);
    markLost();
  };

  // A dead network raises no error by itself, and behind a transaction pooler the lock belongs to
  // some other session. Asking Postgres catches both.
  let timer: ReturnType<typeof setTimeout>;
  const scheduleCheck = () => {
    timer = setTimeout(async () => {
      const mine = await client
        .query(
          `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted
              AND pid = pg_backend_pid() AND objid = $1`,
          [INSTANCE_LOCK_KEY],
        )
        .then((r) => r.rowCount === 1)
        .catch(() => false);
      if (!held) return;
      if (mine) return scheduleCheck();
      lose();
      client.end().catch(() => undefined);
    }, checkMs);
    timer.unref();
  };
  scheduleCheck();
  void gone.then(lose);

  return {
    get held() {
      return held;
    },
    lost,
    async release() {
      lose();
      await client.end().catch(() => undefined);
    },
  };
}
