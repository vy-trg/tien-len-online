import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "server",
          include: ["packages/**/*.test.ts", "server/**/*.test.ts", "scripts/**/*.test.ts"],
          globalSetup: ["server/src/testing/globalSetup.ts"],
          // Integration tests share one Postgres database and truncate it between tests.
          fileParallelism: false,
          testTimeout: 20000,
        },
      },
      "client",
    ],
  },
});
