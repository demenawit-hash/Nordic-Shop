import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { route } from "@/server/http";
import { sendDueGiftCards } from "@/server/gift-cards/service";
import { sweepStaleArtworks } from "@/server/jobs";
import { safeEqual } from "@/server/security/signing";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Vercel Cron (daily): re-enqueue artworks whose background job died; email gift cards scheduled for today. */
export const GET = route("cron.sweep", async (req) => {
  const secret = getEnv().CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const requeued = await sweepStaleArtworks();
  const giftCardsSent = await sendDueGiftCards();
  return NextResponse.json({ requeued, giftCardsSent });
});
