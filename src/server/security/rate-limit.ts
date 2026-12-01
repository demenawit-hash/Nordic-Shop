import { sql } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { getDb } from "@/server/db/client";

/**
 * Atomic fixed-window counter stored in Postgres. Returns the hit count in
 * the current window.
 */
export async function hit(key: string, windowSeconds: number): Promise<number> {
  const db = await getDb();
  const rows = await db.execute<{ count: number }>(sql`
    insert into rate_limits (key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) then now() else rate_limits.window_start end
    returning count`);
  const list = Array.isArray(rows) ? rows : (rows as unknown as { rows: { count: number }[] }).rows;
  return Number(list[0]?.count ?? 0);
}

export async function enforceRateLimit(key: string, limit: number, windowSeconds = 3600) {
  if (limit <= 0) return;
  const count = await hit(key, windowSeconds);
  if (count > limit) throw new AppError("RATE_LIMITED", "You're going a little fast. Please wait a while and try again.", 429);
}
