import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/logger";
import { handlePaymentEvent } from "@/server/orders/service";
import { getPayments } from "@/server/payments";

export const dynamic = "force-dynamic";

/**
 * Stripe webhook: signature verified on the raw body. Returns 2xx only after
 * the event committed (or was a duplicate), so Stripe retries real failures.
 */
export async function POST(req: Request) {
  if (getEnv().PAYMENT_PROVIDER !== "stripe") return NextResponse.json({ error: "not enabled" }, { status: 404 });
  const raw = await req.text();
  let evt;
  try {
    evt = await getPayments().parseWebhook(raw, req.headers);
  } catch (err) {
    log.warn("stripe_webhook_invalid_signature", { err: (err as Error).message });
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  try {
    const result = await handlePaymentEvent(evt);
    log.info("stripe_webhook", { eventId: evt.eventId, type: evt.rawType, result });
    return NextResponse.json({ received: true, result });
  } catch (err) {
    log.error("stripe_webhook_failed", { eventId: evt.eventId, type: evt.rawType, err });
    try {
      const Sentry = await import("@sentry/nextjs");
      Sentry.captureException(err, { tags: { webhook: "stripe", eventId: evt.eventId } });
    } catch {
      /* optional */
    }
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }
}
