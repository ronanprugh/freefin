/** Applies pending migrations to the database at DATABASE_URL. */
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const pool = new Pool({ connectionString: url });
  await migrate(drizzle(pool), { migrationsFolder: "./db/migrations" });
  await pool.end();
  console.log("Migrations applied.");
}

main().catch((e) => {
  console.error("Migration failed:", e);
  process.exitCode = 1;
});
