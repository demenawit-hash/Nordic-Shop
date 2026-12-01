import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { giftCards } from "@/server/db/schema";
import { giftCardPdf } from "@/server/gift-cards/pdf";
import { verifyGiftCardPdfToken } from "@/server/gift-cards/service";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";

/** The printable PDF of a paid gift card, from the signed link in its email. */
export const GET = route("giftCards.pdf", async (req) => {
  const id = verifyGiftCardPdfToken(new URL(req.url).searchParams.get("t"));
  if (!id) return NextResponse.json({ error: "not found" }, { status: 404 });
  const db = await getDb();
  const card = await db.query.giftCards.findFirst({ where: eq(giftCards.id, id), with: { variant: true } });
  if (!card?.code) return NextResponse.json({ error: "not found" }, { status: 404 });
  const pdf = await giftCardPdf(card);
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${card.locale === "fi" ? "lahjakortti" : "gift-card"}-${card.code}.pdf"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
});
