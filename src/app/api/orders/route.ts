import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getEnv } from "@/lib/env";
import { REF_COOKIE, resolveReferral } from "@/server/affiliates/service";
import { route } from "@/server/http";
import { CheckoutSchema, createOrderAndCheckout } from "@/server/orders/service";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { assertSameOrigin, clientIp, readJson } from "@/server/security/request";
import { ensureProfile } from "@/server/session/customer";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // may have to build the print file if the customer orders before it is ready

/** Creates a pending order (price from DB, exact print file pinned) and a checkout session. */
export const POST = route("orders.create", async (req) => {
  assertSameOrigin(req);
  await enforceRateLimit(`checkout:ip:${clientIp(req)}`, getEnv().CHECKOUT_RATE_LIMIT_PER_IP_PER_HOUR);
  const input = CheckoutSchema.parse(await readJson(req));
  // A customer opening a shared link on another device gets a fresh session.
  const profileId = await ensureProfile(input.utm ?? null);
  // Affiliate credit only from the signed referral cookie, validated against the database.
  const referral = await resolveReferral((await cookies()).get(REF_COOKIE)?.value);
  const result = await createOrderAndCheckout(profileId, input, referral);
  return NextResponse.json(result, { status: 201 });
});
