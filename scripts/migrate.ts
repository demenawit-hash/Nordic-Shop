import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { getDb, closeDb } from "../src/server/db/client";

/** Applies SQL migrations in ./drizzle. PGlite URLs migrate automatically on connect. */
async function main() {
  const url = process.env.DATABASE_URL ?? "pglite://.data/pglite";
  if (url.startsWith("pglite:")) {
    await getDb();
    await closeDb();
    console.log("PGlite database migrated");
    return;
  }
  // Migrations need a session connection (use the direct/session pooler URL, port 5432).
  const client = postgres(process.env.DIRECT_DATABASE_URL ?? url, { max: 1, prepare: false });
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.end();
  console.log("Migrations applied");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
