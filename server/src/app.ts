import { createServer, type Server as HttpServer } from "node:http";
import express from "express";
import type pg from "pg";
import { Server } from "socket.io";
import { createEventStore } from "./db/eventStore";
import type { RandomInt } from "./game/shuffle";
import { RoomRegistry } from "./rooms";
import { registerSocketHandlers } from "./socket";

export interface AppOptions {
  pool: pg.Pool;
  rand?: RandomInt;
  now?: () => number;
  /** How often idle rooms are swept. */
  sweepMs?: number;
}

export interface App {
  httpServer: HttpServer;
  io: Server;
  rooms: RoomRegistry;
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

  const httpServer = createServer(app);
  const io = new Server(httpServer);
  const rooms = new RoomRegistry();
  registerSocketHandlers(io, { store: createEventStore(pool), rooms, rand: options.rand, now });

  const sweeper = setInterval(() => {
    for (const code of rooms.sweep(now())) io.in(code).disconnectSockets(true);
  }, options.sweepMs ?? 60_000);
  sweeper.unref();

  return {
    httpServer,
    io,
    rooms,
    async close() {
      clearInterval(sweeper);
      await io.close(); // also closes httpServer
    },
  };
}
