import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// The single .env lives at the repo root; real environment variables win over it.
dotenv.config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });

export const PORT = Number(process.env.PORT ?? 3000);
export const DATABASE_URL = process.env.DATABASE_URL;
