import path from "node:path";
import { mkdirSync } from "node:fs";
import { drizzle as drizzlePg, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { getEnv } from "@/lib/env";

/**
 * Both drivers expose the same Drizzle query API. PGlite (embedded Postgres in
 * WASM) is only used for local demo mode and tests; production uses postgres.js
 * against Supabase.
 */
export type Database = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbOrTx = Database | Tx;

type Holder = { db?: Promise<Database>; close?: () => Promise<void> };
const g = globalThis as unknown as { __petDb?: Holder };

export const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

async function createDb(url: string): Promise<{ db: Database; close: () => Promise<void> }> {
  if (url.startsWith("pglite:")) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const location = url.slice("pglite:".length).replace(/^\/\//, "");
    let client;
    if (location === "memory" || location === "") {
      client = new PGlite();
    } else {
      mkdirSync(path.resolve(location), { recursive: true });
      client = new PGlite(path.resolve(location));
    }
    const db = drizzle(client, { schema });
    // Demo/test convenience: embedded DB migrates (and, outside tests, seeds) itself.
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    // Seeding is idempotent (and never touches prices), so the demo DB always has the current character line-up.
    if (process.env.APP_ENV !== "test") {
      const { seedCatalog } = await import("@/server/catalog/seed");
      const { DEFAULT_GENERATION_MODEL } = await import("@/server/catalog/seed-data");
      await seedCatalog(db as unknown as Database, { model: process.env.FAL_GENERATION_MODEL ?? DEFAULT_GENERATION_MODEL });
    }
    return { db: db as unknown as Database, close: () => client.close() };
  }
  // Supabase pooler (transaction mode) does not support prepared statements.
  const client = postgres(url, { prepare: false, max: 5, idle_timeout: 20 });
  return { db: drizzlePg(client, { schema }), close: () => client.end() };
}

export function getDb(): Promise<Database> {
  const holder = (g.__petDb ??= {});
  if (!holder.db) {
    holder.db = createDb(getEnv().DATABASE_URL).then(({ db, close }) => {
      holder.close = close;
      return db;
    });
    holder.db.catch(() => {
      holder.db = undefined;
    });
  }
  return holder.db;
}

/** Tests: replace the singleton with a specific database. */
export function setDbForTesting(db: Database | undefined) {
  const holder = (g.__petDb ??= {});
  holder.db = db ? Promise.resolve(db) : undefined;
}

export async function closeDb() {
  const holder = g.__petDb;
  if (holder?.close) await holder.close();
  if (holder) {
    holder.db = undefined;
    holder.close = undefined;
  }
}

export { schema };
