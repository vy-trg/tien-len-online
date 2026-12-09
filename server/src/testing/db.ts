import pg from "pg";
import "../config";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://tienlen:tienlen@localhost:5432/tienlen_test";

/** Tests truncate tables, so refuse to touch anything that is not clearly a test database. */
export function assertTestDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to run tests against "${name}": database name must end with _test`);
  }
}

export function createTestPool(): pg.Pool {
  assertTestDatabase(TEST_DATABASE_URL);
  return new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
}

export async function resetTables(pool: pg.Pool): Promise<void> {
  await pool.query("TRUNCATE game_events, games CASCADE");
}
