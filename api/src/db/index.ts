import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { inLambda } from "@/lib/env";
import { poolConfig } from "./config";
import { observePool } from "./observe";
import * as schema from "./schema";

// Singleton que sobrevive al HMR de `next dev`
const g = globalThis as unknown as { pool?: Pool };
const pool = observePool(
  g.pool ?? new Pool(poolConfig(process.env.DATABASE_URL ?? "postgres://app:app@localhost:5432/app", inLambda())),
);
if (process.env.NODE_ENV !== "production") g.pool = pool;

export const db = drizzle(pool, { schema });
export type DB = typeof db;
