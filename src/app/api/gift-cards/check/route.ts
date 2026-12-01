import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { findUsableGiftCard, giftCardCoverCents } from "@/server/gift-cards/service";
import { route } from "@/server/http";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { assertSameOrigin, clientIp, readJson } from "@/server/security/request";
import { getSessionProfileId } from "@/server/session/customer";

export const dynamic = "force-dynamic";

const Body = z.object({ code: z.string().trim().min(1).max(40) }).strict();

/** Checks a gift card for the order form. Placing the order checks it again and holds it. */
export const POST = route("giftCards.check", async (req) => {
  assertSameOrigin(req);
  // Low limit: guessing codes should be slow (and they are ~59 bits anyway).
  await enforceRateLimit(`giftcard-check:ip:${clientIp(req)}`, 20);
  const { code } = Body.parse(await readJson(req));
  const db = await getDb();
  const card = await findUsableGiftCard(code, { db, profileId: await getSessionProfileId() });
  return NextResponse.json({ code: card.code, variantSku: card.variantSku, coverCents: await giftCardCoverCents(card, db) });
});
