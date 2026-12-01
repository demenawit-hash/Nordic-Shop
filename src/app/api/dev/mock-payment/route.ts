import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { getDb } from "@/server/db/client";
import { giftCards, orders } from "@/server/db/schema";
import { route } from "@/server/http";
import { handlePaymentEvent } from "@/server/orders/service";
import { MockPaymentProvider } from "@/server/payments";
import { assertSameOrigin, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

const Body = z.object({ sessionId: z.string().startsWith("mock_cs_"), outcome: z.enum(["paid", "failed", "expired"]) });

/** Simulates the payment provider webhook in demo mode. Disabled unless PAYMENT_PROVIDER=mock. */
export const POST = route("dev.mockPayment", async (req) => {
  if (getEnv().PAYMENT_PROVIDER !== "mock" || getEnv().APP_ENV === "production") throw new AppError("NOT_FOUND", "Not found", 404);
  assertSameOrigin(req);
  const { sessionId, outcome } = Body.parse(await readJson(req));
  const db = await getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.checkoutSessionId, sessionId) });
  if (!order) {
    const card = await db.query.giftCards.findFirst({ where: eq(giftCards.checkoutSessionId, sessionId) });
    if (!card) throw new AppError("NOT_FOUND", "Checkout session not found", 404);
    const result = await handlePaymentEvent(MockPaymentProvider.event({ sessionId, giftCardId: card.id, outcome, amountTotalCents: card.priceCents, currency: card.currency }));
    return NextResponse.json({ result, giftCardId: card.id });
  }
  const result = await handlePaymentEvent(
    MockPaymentProvider.event({ sessionId, orderId: order.id, outcome, amountTotalCents: order.totalCents, currency: order.currency }),
  );
  return NextResponse.json({ result, orderId: order.id });
});
