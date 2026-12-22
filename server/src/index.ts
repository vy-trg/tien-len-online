import pg from "pg";
import { createApp } from "./app";
import { DATABASE_URL, PORT } from "./config";

if (!DATABASE_URL) {
  console.error("DATABASE_URL is not set (see .env.example)");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 2000 });
const app = createApp({ pool });

try {
  await app.recover();
  console.log(`Recovered ${app.rooms.size} room(s)`);
} catch (err) {
  // Listening without the rooms would answer ROOM_NOT_FOUND, and clients would drop their tokens.
  console.error("Could not recover rooms from the database", err);
  process.exit(1);
}

app.httpServer.listen(PORT, () => console.log(`Server listening on :${PORT}`));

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
