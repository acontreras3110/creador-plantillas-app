import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { vi } from "vitest";
import * as schema from "@/db/schema";

// Postgres real en memoria (WASM) con las mismas migraciones que producción
const client = new PGlite();
const testDb = drizzle(client, { schema });
await migrate(testDb, { migrationsFolder: "./drizzle" });

vi.mock("@/db", () => ({ db: testDb }));

// Los tests de la API van sin login; `auth.test.ts` lo activa para los suyos.
process.env.AUTH_DISABLED = "1";

// El HTML de las plantillas va a S3: en los tests, a un almacén en memoria (cada archivo tiene el suyo).
import { setHtmlStore } from "@/lib/htmlStore";
import { MemoryHtmlStore } from "./helpers/memoryHtmlStore";
export const htmlStore = new MemoryHtmlStore();
setHtmlStore(htmlStore);
