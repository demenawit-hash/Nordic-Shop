import { getEnv } from "@/lib/env";
import { log } from "@/lib/logger";

/**
 * Server-side PostHog capture (fire-and-forget). Never send images, emails
 * or addresses as properties.
 */
export async function track(event: string, distinctId: string, properties: Record<string, unknown> = {}) {
  const env = getEnv();
  if (!env.NEXT_PUBLIC_POSTHOG_KEY || env.APP_ENV === "test") return;
  try {
    await fetch(`${env.NEXT_PUBLIC_POSTHOG_HOST}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: env.NEXT_PUBLIC_POSTHOG_KEY, event, distinct_id: distinctId, properties: { ...properties, source: "server" } }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (err) {
    log.warn("analytics_failed", { event, err });
  }
}
