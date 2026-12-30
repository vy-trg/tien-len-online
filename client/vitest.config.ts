import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    name: "client",
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    // Vitest empties CSS files by default; the palette test reads one.
    css: { include: [/styles\.css\?raw/] },
    setupFiles: ["src/testing/setup.ts"],
  },
});
