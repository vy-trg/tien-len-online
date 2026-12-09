import pg from "pg";
import { migrate } from "../db/migrate";
import { TEST_DATABASE_URL, assertTestDatabase } from "./db";

export default async function setup(): Promise<void> {
  assertTestDatabase(TEST_DATABASE_URL);
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, connectionTimeoutMillis: 3000 });
  try {
    await migrate(pool);
  } catch (err) {
    throw new Error(
      `Cannot migrate the test database (${(err as Error).message}). ` +
        "Is Postgres up? Run: npm run db:up",
      { cause: err },
    );
  } finally {
    await pool.end();
  }
}
