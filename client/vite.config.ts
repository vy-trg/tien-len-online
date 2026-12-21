import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// The one .env lives at the repo root, next to the server's. PORT is the server's port.
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, "");
  const server = `http://localhost:${env.PORT ?? 3000}`;
  return {
    plugins: [react()],
    server: {
      proxy: {
        "/socket.io": { target: server, ws: true },
        "/api": { target: server },
      },
    },
  };
});
