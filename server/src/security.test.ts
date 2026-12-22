import { mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { io as connect } from "socket.io-client";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createHarness } from "./testing/harness";

const dir = mkdtempSync(join(tmpdir(), "tl-client-"));
writeFileSync(join(dir, "index.html"), "<!doctype html><title>spa</title>");
const h = createHarness({ clientDir: dir });
afterEach(() => h.app.close());
afterAll(() => h.pool.end());

/** Status of a Socket.IO polling handshake sent with these headers. */
const handshake = (headers: Record<string, string>) =>
  new Promise<number | undefined>((resolve, reject) => {
    const req = request(`${h.url}/socket.io/?EIO=4&transport=polling`, { headers }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on("error", reject).end();
  });

describe("security headers", () => {
  it("sends a strict CSP that still works over plain http", async () => {
    await h.start({}, { wait: false });
    const res = await fetch(h.url);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("img-src 'self' data:");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(res.headers.get("x-powered-by")).toBeNull();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("Socket.IO origin", () => {
  it("in production accepts only the same origin", async () => {
    await h.start({ production: true }, { wait: false });
    const host = new URL(h.url).host;
    expect(await handshake({ origin: `http://${host}` })).toBe(200);
    // TLS ends at the proxy, so the page is https while the server sees http.
    expect(await handshake({ origin: "https://game.example", host: "game.example" })).toBe(200);
    // Browsers send no Origin on a same-origin GET.
    expect(await handshake({})).toBe(200);
    expect(await handshake({ origin: "https://evil.example" })).toBe(403);
    expect(await handshake({ origin: "null" })).toBe(403);

    const evil = connect(h.url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      extraHeaders: { origin: "https://evil.example" },
    });
    await new Promise((resolve, reject) => {
      evil.on("connect_error", resolve);
      evil.on("connect", () => reject(new Error("a foreign origin was accepted")));
    });
  });

  it("outside production accepts the Vite dev server", async () => {
    await h.start({ production: false }, { wait: false });
    expect(await handshake({ origin: "http://localhost:5173" })).toBe(200);
  });
});
