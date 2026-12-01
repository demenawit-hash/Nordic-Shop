import { NextResponse } from "next/server";
import { z } from "zod";
import { route } from "@/server/http";
import { findUsablePromo } from "@/server/promo/service";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { assertSameOrigin, clientIp, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

const Body = z.object({ code: z.string().trim().min(1).max(40) }).strict();

/** Checks a promo code for the order form. The order itself re-checks it when it is placed. */
export const POST = route("promo.check", async (req) => {
  assertSameOrigin(req);
  // Low limit: guessing codes should be slow.
  await enforceRateLimit(`promo:ip:${clientIp(req)}`, 20);
  const { code } = Body.parse(await readJson(req));
  const promo = await findUsablePromo(code);
  return NextResponse.json({ code: promo.code, percentOff: promo.percentOff });
});
