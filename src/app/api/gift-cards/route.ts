import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { createGiftCardCheckout, GiftCardPurchaseSchema } from "@/server/gift-cards/service";
import { route } from "@/server/http";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { assertSameOrigin, clientIp, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

/** Starts a gift card purchase: saves the unpaid card (price from the database) and returns the checkout URL. */
export const POST = route("giftCards.create", async (req) => {
  assertSameOrigin(req);
  await enforceRateLimit(`giftcard:ip:${clientIp(req)}`, getEnv().CHECKOUT_RATE_LIMIT_PER_IP_PER_HOUR);
  const input = GiftCardPurchaseSchema.parse(await readJson(req));
  const result = await createGiftCardCheckout(input);
  return NextResponse.json(result, { status: 201 });
});
