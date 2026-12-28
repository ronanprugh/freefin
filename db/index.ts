import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

const store = globalThis as unknown as { spendSorterDb?: Promise<DB> };

/**
 * Neon when DATABASE_URL is set, otherwise an embedded database in ./.data.
 * Neon uses the WebSocket driver because uploads need real transactions.
 */
export function getDb(): Promise<DB> {
  store.spendSorterDb ??= connect().catch((e) => {
    store.spendSorterDb = undefined;
    throw e;
  });
  return store.spendSorterDb;
}

async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const pool = new Pool({ connectionString: url, max: 5 });
    // An idle connection dropped by Neon must not crash the server.
    pool.on("error", (e: Error) => console.error("Database pool:", e.message));
    return drizzle(pool, { schema }) as unknown as DB;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set.");
  const dir = path.join(process.cwd(), ".data", "pglite");
  await mkdir(dir, { recursive: true });
  return openEmbedded(dir);
}

/** Also used by tests, with no directory, as a throwaway database. */
export async function openEmbedded(dir?: string): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, {
    migrationsFolder: path.join(process.cwd(), "db", "migrations"),
  });
  return db as unknown as DB;
}
