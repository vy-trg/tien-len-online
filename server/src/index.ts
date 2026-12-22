import type { AddressInfo } from "node:net";
import { createApp } from "./app";
import { DATABASE_URL, PORT } from "./config";
import { createPool } from "./db/pool";

if (!DATABASE_URL) {
  console.error("DATABASE_URL is not set (see .env.example)");
  process.exit(1);
}

const pool = createPool(DATABASE_URL, {
  connectionTimeoutMillis: 2000,
  // Without a limit, a query on a dead network would block its room, and the shutdown, for minutes.
  query_timeout: 10_000,
});
const app = createApp({ pool, lockUrl: DATABASE_URL });

// Listen before waiting for the lock: the host stops the old server, which holds the lock, only
// once this one answers its health check.
app.httpServer.listen(PORT, "0.0.0.0", () => {
  const { address, port } = app.httpServer.address() as AddressInfo;
  console.log(`Server listening on ${address}:${port}, waiting for the instance lock`);
  app.start();
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    console.log("Forcing exit");
    process.exit(1);
  }
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);
  // If something hangs (a stuck DB call), do not keep the terminal waiting forever.
  setTimeout(() => process.exit(1), 10_000).unref();
  try {
    await app.close();
    await pool.end();
    process.exit(0);
  } catch (err) {
    console.error("Shutdown failed", err);
    process.exit(1);
  }
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => void shutdown(signal));
}
