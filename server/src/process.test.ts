import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { TEST_DATABASE_URL } from "./testing/db";

const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

async function run() {
  const port = await freePort();
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, PORT: String(port), DATABASE_URL: TEST_DATABASE_URL },
  });
  children.push(child);
  let output = "";
  child.stdout.on("data", (d) => (output += String(d)));
  child.stderr.on("data", (d) => (output += String(d)));
  const exited = new Promise<number | null>((r) => child.on("exit", r));
  const active = () =>
    fetch(`http://127.0.0.1:${port}/api/health`)
      .then((r) => r.json() as Promise<{ active: boolean }>)
      .then((b) => b.active);
  return { child, port, exited, active, output: () => output };
}

const eventually = { timeout: 10_000, interval: 50 };

describe("the server process", () => {
  it("listens on PORT on every interface while it waits, and takes over after SIGTERM", async () => {
    const one = await run();
    await expect.poll(() => one.active().catch(() => null), eventually).toBe(true);
    expect(one.output()).toContain(`0.0.0.0:${one.port}`);

    const two = await run();
    await expect.poll(() => two.active().catch(() => null), eventually).toBe(false);

    one.child.kill("SIGTERM");
    expect(await one.exited).toBe(0);
    await expect.poll(two.active, eventually).toBe(true);
    two.child.kill("SIGTERM");
    expect(await two.exited).toBe(0);
  }, 40_000);
});
