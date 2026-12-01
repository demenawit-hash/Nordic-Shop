import { logger, schedules, task } from "@trigger.dev/sdk";
import { ProviderError } from "../src/lib/errors";
import { runArtworkPipeline } from "../src/server/generation/pipeline";
import { sweepStaleArtworks } from "../src/server/jobs";

/**
 * Durable artwork pipeline. The pipeline is idempotent, so Trigger.dev
 * retries (with exponential backoff) never pay twice for a finished step.
 */
export const processArtwork = task({
  id: "process-artwork",
  maxDuration: 900,
  queue: { concurrencyLimit: 10 },
  retry: { maxAttempts: 4, factor: 2.5, minTimeoutInMs: 2000, maxTimeoutInMs: 30_000, randomize: true },
  catchError: async ({ error }) => {
    if (error instanceof ProviderError && !error.retryable) return { skipRetrying: true };
  },
  run: async (payload: { artworkId: string }) => {
    const result = await runArtworkPipeline(payload.artworkId);
    logger.info("artwork processed", { artworkId: payload.artworkId, status: result.status });
    return result;
  },
});

/** Safety net: re-enqueue artworks stuck in progress (e.g. after a deploy). */
export const sweepStuckArtworks = schedules.task({
  id: "sweep-stuck-artworks",
  cron: "*/10 * * * *",
  run: async () => ({ requeued: await sweepStaleArtworks() }),
});
