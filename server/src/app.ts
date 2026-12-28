import { existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import helmet from "helmet";
import type pg from "pg";
import { Server } from "socket.io";
import { createEventStore } from "./db/eventStore";
import { acquireInstanceLock, pause } from "./db/instanceLock";
import type { RandomInt } from "./game/shuffle";
import { recoverRooms } from "./recovery";
import { RoomRegistry } from "./rooms";
import { registerSocketHandlers } from "./socket";

export interface AppOptions {
  pool: pg.Pool;
  /** Direct (not pooled) URL of the same database, for the connection that holds the lock. */
  lockUrl: string;
  /** How often to try for the lock, and to check it is still held; tests shorten them. */
  lockRetryMs?: number;
  lockCheckMs?: number;
  /** Turns on the same-origin check for Socket.IO. */
  production?: boolean;
  rand?: RandomInt;
  now?: () => number;
  /** How often idle rooms are swept. */
  sweepMs?: number;
  /** How long a bot waits before moving; tests shorten it. */
  botDelayMs?: () => number;
  /** Built client to serve. Defaults to client/dist; ignored if it has not been built. */
  clientDir?: string;
}

const DEFAULT_CLIENT_DIR = fileURLToPath(new URL("../../client/dist", import.meta.url));

export interface App {
  httpServer: HttpServer;
  io: Server;
  rooms: RoomRegistry;
  /** True while this is the one instance that holds the lock and serves rooms. */
  readonly active: boolean;
  /** Starts waiting for the lock; once it is held, recovers the rooms and becomes active. */
  start(): void;
  /** Finishes accepted work, closes every connection, then releases the lock. */
  close(): Promise<void>;
}

/**
 * Whether a Socket.IO handshake comes from a page this server served. Only the host is compared:
 * TLS ends at the proxy, so the scheme differs. Browsers send no Origin on a same-origin GET.
 */
function isSameOrigin({ headers }: IncomingMessage): boolean {
  if (headers.origin === undefined) return true;
  return URL.canParse(headers.origin) && new URL(headers.origin).host === headers.host;
}

/** Builds the Express + Socket.IO server without listening, so tests can pick their own port. */
export function createApp(options: AppOptions): App {
  const { pool } = options;
  const now = options.now ?? Date.now;
  const production = options.production ?? process.env.NODE_ENV === "production";
  const app = express();
  app.set("trust proxy", 1); // one proxy in front: Render, or nginx/Caddy on an own server
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "style-src": ["'self'"],
          "font-src": ["'self'"],
          // Would break plain http, such as trying the production image on localhost.
          "upgrade-insecure-requests": null,
        },
      },
      // The app must not decide for other sites on the same domain.
      strictTransportSecurity: { includeSubDomains: false },
    }),
  );

  app.get("/api/health", async (_req, res) => {
    let db = false;
    try {
      await pool.query("SELECT 1");
      db = true;
    } catch {
      // reported as db: false
    }
    res.json({ ok: true, db, active });
  });

  const clientDir = options.clientDir ?? DEFAULT_CLIENT_DIR;
  if (existsSync(join(clientDir, "index.html"))) {
    app.use(express.static(clientDir));
    // Any other page load is the single-page app; /api and /socket.io are never rewritten.
    app.use((req, res, next) => {
      const isApi = req.path === "/api" || req.path.startsWith("/api/");
      if (req.method !== "GET" || isApi || req.path.startsWith("/socket.io")) return next();
      res.sendFile(join(clientDir, "index.html"));
    });
  }

  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    allowRequest: (req, callback) => callback(null, !production || isSameOrigin(req)),
  });
  const rooms = new RoomRegistry();
  const store = createEventStore(pool);
  let active = false;
  const handlers = registerSocketHandlers(io, {
    store,
    rooms,
    isActive: () => active,
    rand: options.rand,
    now,
    botDelayMs: options.botDelayMs,
  });

  const sweeper = setInterval(() => {
    if (!active) return;
    for (const code of rooms.sweep(now())) {
      // Without this the client would read the disconnect as "seat opened in another tab".
      io.in(code).emit("room:closed");
      io.in(code).disconnectSockets(true);
    }
  }, options.sweepMs ?? 60_000);
  sweeper.unref();

  const closing = new AbortController();
  const closed = new Promise<void>((resolve) => {
    closing.signal.addEventListener("abort", () => resolve());
  });

  /** Holds the lock for as long as possible, and serves rooms only while it is held. */
  async function lead(): Promise<void> {
    const { signal } = closing;
    const retryMs = options.lockRetryMs ?? 1000;
    while (!signal.aborted) {
      const lock = await acquireInstanceLock({
        connectionString: options.lockUrl,
        signal,
        retryMs,
        checkMs: options.lockCheckMs,
      });
      if (!lock) return;
      try {
        // Writes accepted before an earlier loss of the lock must be in the log before we read it.
        await handlers.drain();
        rooms.clear();
        await recoverRooms(store, rooms, now());
      } catch (err) {
        console.error("[lock] could not recover the rooms, trying again", err);
        await lock.release();
        await pause(retryMs, signal);
        continue;
      }
      if (lock.held && !stopping) {
        active = true;
        console.log(`Active: recovered ${rooms.size} room(s)`);
        handlers.resumeTimers();
      }
      await Promise.race([lock.lost, closed]);
      if (!signal.aborted) {
        console.error("[lock] lost the instance lock, no longer active");
        active = false;
        handlers.stopTimers();
        rooms.clear();
        handlers.dropConnections();
      }
      await lock.release();
    }
  }

  let stopping: Promise<void> | undefined;
  let leading: Promise<void> | undefined;

  async function shutDown(): Promise<void> {
    active = false;
    clearInterval(sweeper);
    handlers.stopTimers();
    await handlers.drain();
    await io.close(); // also closes httpServer
    closing.abort();
    await leading; // releases the lock
  }

  return {
    httpServer,
    io,
    rooms,
    get active() {
      return active;
    },
    start() {
      leading ??= lead();
    },
    close: () => (stopping ??= shutDown()),
  };
}
