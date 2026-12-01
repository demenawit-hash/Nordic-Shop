import { and, eq, inArray } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { ProviderError } from "@/lib/errors";
import { log } from "@/lib/logger";
import { getDb } from "@/server/db/client";
import { artworks, generations } from "@/server/db/schema";
import { findStaleArtworks, runArtworkPipeline } from "@/server/generation/pipeline";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In-process runner with exponential backoff on transient errors. */
export async function runPipelineWithRetries(artworkId: string, maxTries = 4) {
  const delays = [2000, 5000, 15000];
  for (let i = 1; i <= maxTries; i++) {
    try {
      return await runArtworkPipeline(artworkId);
    } catch (err) {
      const retryable = !(err instanceof ProviderError) || err.retryable;
      log.error("pipeline_error", { artworkId, try: i, retryable, err });
      if (!retryable || i === maxTries) {
        const db = await getDb();
        // Keep the cause (e.g. "[fal] HTTP 403: … Exhausted balance") visible in admin, not only in the logs.
        const detail = (err as Error).message.slice(0, 500);
        await db
          .update(generations)
          .set({ status: "failed", error: detail, completedAt: new Date() })
          .where(and(eq(generations.artworkId, artworkId), inArray(generations.status, ["pending", "submitted"])));
        await db.update(artworks).set({ status: "failed", failureReason: `pipeline_error: ${detail}` }).where(eq(artworks.id, artworkId));
        return { status: "failed" as const };
      }
      await sleep(delays[i - 1] ?? 15000);
    }
  }
}

let afterFn: ((cb: () => Promise<unknown>) => void) | null | undefined;

async function scheduleInline(task: () => Promise<unknown>) {
  if (afterFn === undefined) {
    try {
      const mod = await import("next/server");
      afterFn = mod.after as unknown as (cb: () => Promise<unknown>) => void;
    } catch {
      afterFn = null;
    }
  }
  try {
    if (afterFn) {
      // Keeps the serverless function alive after the response is sent.
      afterFn(task);
      return;
    }
  } catch {
    // Not inside a request scope (scripts/tests): fall through.
  }
  void task();
}

/**
 * Enqueue artwork processing. JOB_RUNNER=trigger uses Trigger.dev (durable,
 * retried, observable); JOB_RUNNER=inline runs in-process after the response.
 */
export async function enqueueArtwork(artworkId: string) {
  const env = getEnv();
  if (env.JOB_RUNNER === "trigger") {
    const { tasks } = await import("@trigger.dev/sdk");
    const handle = await tasks.trigger("process-artwork", { artworkId });
    const db = await getDb();
    await db.update(artworks).set({ jobRunId: handle.id }).where(eq(artworks.id, artworkId));
    return;
  }
  await scheduleInline(() => runPipelineWithRetries(artworkId));
}

/** Re-enqueue artworks whose job died. Called by cron and by status polling. */
export async function sweepStaleArtworks() {
  const stale = await findStaleArtworks(getEnv().STALE_JOB_MINUTES);
  for (const a of stale) {
    log.warn("artwork_requeued", { artworkId: a.id });
    const db = await getDb();
    await db.update(artworks).set({ updatedAt: new Date() }).where(eq(artworks.id, a.id));
    await enqueueArtwork(a.id);
  }
  return stale.length;
}
