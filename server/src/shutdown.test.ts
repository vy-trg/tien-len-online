import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createApp, type App, type AppOptions } from "./app";
import { createRoom } from "./rooms";
import { createTestPool, TEST_DATABASE_URL } from "./testing/db";

const pool = createTestPool();
const apps: App[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
});

async function listen(options: Partial<AppOptions> = {}) {
  const app = createApp({ pool, lockUrl: TEST_DATABASE_URL, ...options });
  apps.push(app);
  await new Promise<void>((r) => app.httpServer.listen(0, "127.0.0.1", r));
  return { app, url: `http://127.0.0.1:${(app.httpServer.address() as AddressInfo).port}` };
}

describe("graceful shutdown", () => {
  it("close() waits for queued room work to finish, then resolves", async () => {
    const { app } = await listen();
    const room = createRoom({
      gameId: "g",
      code: "ABCDE",
      state: {
        phase: "lobby",
        host: 0,
        players: [],
        game: null,
        gameNumber: 0,
        stats: [],
        tableIsChop: false,
        played: [],
        round: [],
        waiting: [],
        waiterCount: 0,
        picks: {},
        former: [],
      },
      nextSeq: 0,
      now: 0,
    });
    app.rooms.add(room);
    let jobDone = false;
    void room.run(async () => {
      await new Promise((r) => setTimeout(r, 150));
      jobDone = true;
    });
    await app.close();
    expect(jobDone).toBe(true);
  });

  it("stops accepting connections", async () => {
    const { app, url } = await listen();
    await app.close();
    await expect(fetch(`${url}/api/health`)).rejects.toThrow();
  });

  it("can be closed twice without throwing", async () => {
    const { app } = await listen();
    await app.close();
    await expect(app.close()).resolves.toBeUndefined();
  });
});

describe("serving the built client", () => {
  const dir = mkdtempSync(join(tmpdir(), "tl-client-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>spa</title>");
  writeFileSync(join(dir, "asset.txt"), "asset");

  it("serves files, falls back to index.html for app routes, and leaves /api alone", async () => {
    const { url } = await listen({ clientDir: dir });
    expect(await fetch(`${url}/asset.txt`).then((r) => r.text())).toBe("asset");
    expect(await fetch(`${url}/`).then((r) => r.text())).toContain("<title>spa</title>");
    expect(await fetch(`${url}/room/ABCDE`).then((r) => r.text())).toContain("<title>spa</title>");
    expect((await fetch(`${url}/api/nope`)).status).toBe(404);
    expect(await fetch(`${url}/api/health`).then((r) => r.json())).toMatchObject({ ok: true });
    expect((await fetch(`${url}/socket.io/?EIO=4&transport=polling`)).status).toBe(200);
  });

  it("does nothing when there is no build", async () => {
    const { url } = await listen({ clientDir: join(dir, "missing") });
    expect((await fetch(`${url}/`)).status).toBe(404);
  });
});
