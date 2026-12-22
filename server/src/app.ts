import { existsSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type pg from "pg";
import { Server } from "socket.io";
import { createEventStore } from "./db/eventStore";
import type { RandomInt } from "./game/shuffle";
import { recoverRooms } from "./recovery";
import { RoomRegistry } from "./rooms";
import { registerSocketHandlers } from "./socket";

export interface AppOptions {
  pool: pg.Pool;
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
  /** Brings back the rooms that were active before a restart. Call once, before listening. */
  recover(): Promise<void>;
  close(): Promise<void>;
}

/** Builds the Express + Socket.IO server without listening, so tests can pick their own port. */
export function createApp(options: AppOptions): App {
  const { pool } = options;
  const now = options.now ?? Date.now;
  const app = express();

  app.get("/api/health", async (_req, res) => {
    let db = false;
    try {
      await pool.query("SELECT 1");
      db = true;
    } catch {
      // reported as db: false
    }
    res.json({ ok: true, db });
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
  const io = new Server(httpServer);
  const rooms = new RoomRegistry();
  const store = createEventStore(pool);
  const handlers = registerSocketHandlers(io, {
    store,
    rooms,
    rand: options.rand,
    now,
    botDelayMs: options.botDelayMs,
  });

  const sweeper = setInterval(() => {
    for (const code of rooms.sweep(now())) io.in(code).disconnectSockets(true);
  }, options.sweepMs ?? 60_000);
  sweeper.unref();

  return {
    httpServer,
    io,
    rooms,
    async recover() {
      await recoverRooms(store, rooms, now());
      handlers.resumeBots();
    },
    /** Stops accepting connections, closes sockets, then waits for in-flight room work. */
    async close() {
      clearInterval(sweeper);
      handlers.stopBots();
      const closing = io.close(); // also closes httpServer
      await Promise.all(rooms.all().map((room) => room.idle()));
      await closing;
    },
  };
}
