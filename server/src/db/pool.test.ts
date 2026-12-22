import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "../testing/db";
import { createEventStore } from "./eventStore";
import { createPool } from "./pool";

const admin = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 1 });
const pool = createPool(TEST_DATABASE_URL);
afterEach(() => vi.restoreAllMocks());

const pidOf = async (c: Pick<pg.PoolClient, "query">) =>
  (await c.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
const kill = (pid: number) => admin.query("SELECT pg_terminate_backend($1)", [pid]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// An "error" event nobody listens to is an uncaught exception, which fails the vitest run.
describe("createPool", () => {
  it("survives an idle connection being dropped, and the next query works", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await kill(await pidOf(pool as never));
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    expect((await pool.query("SELECT 1 AS n")).rows).toEqual([{ n: 1 }]);
  });

  it("survives a connection being dropped in the middle of a transaction", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const connect = pool.connect.bind(pool);
    vi.spyOn(pool, "connect").mockImplementationOnce((async () => {
      const client = await connect();
      const query = client.query.bind(client) as (...a: unknown[]) => Promise<unknown>;
      // Between two statements no query is running, so nothing else would catch the error.
      client.query = (async (...args: unknown[]) => {
        const result = await query(...args);
        if (args[0] === "BEGIN") {
          await kill((client as unknown as { processID: number }).processID);
          await sleep(100);
        }
        return result;
      }) as never;
      return client;
    }) as never);
    const store = createEventStore(pool);
    await expect(store.createGame("DROPS", [])).rejects.toThrow();
    expect((await pool.query("SELECT 1 AS n")).rows).toEqual([{ n: 1 }]);
  });

  it("sslmode=verify-full checks the server certificate", async () => {
    const ssl = (url: string) => (new pg.Client(url) as unknown as { ssl: unknown }).ssl;
    expect(ssl("postgres://u:p@db.example.com/x?sslmode=verify-full")).toEqual({});
    expect(ssl("postgres://u:p@db.example.com/x?sslmode=no-verify")).toEqual({
      rejectUnauthorized: false,
    });
    // It never falls back to plain text: this test database speaks no SSL.
    const strict = createPool(`${TEST_DATABASE_URL}?sslmode=verify-full`);
    await expect(strict.query("SELECT 1")).rejects.toThrow(/SSL/);
    await strict.end();
  });
});
