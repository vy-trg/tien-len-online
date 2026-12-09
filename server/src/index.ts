import pg from "pg";
import { createApp } from "./app";
import { DATABASE_URL, PORT } from "./config";

if (!DATABASE_URL) {
  console.error("DATABASE_URL is not set (see .env.example)");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 2000 });
const app = createApp({ pool });

app.httpServer.listen(PORT, () => console.log(`Server listening on :${PORT}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app
      .close()
      .then(() => pool.end())
      .then(() => process.exit(0));
  });
}
