import { eq } from "drizzle-orm";
import sharp from "sharp";
import { log } from "@/lib/logger";
import { getDb } from "@/server/db/client";
import { orderItems } from "@/server/db/schema";
import { verifyOrderArtToken } from "@/server/orders/assets";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";

/** The ordered artwork's preview as a JPEG, for the Stripe Checkout line item (signed link, see server/orders/assets.ts). */
export async function GET(req: Request) {
  const orderId = verifyOrderArtToken(new URL(req.url).searchParams.get("t"));
  if (!orderId) return new Response("Not found", { status: 404 });
  try {
    const db = await getDb();
    const item = await db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId), with: { output: true } });
    const key = item?.output.previewKey;
    if (!key) return new Response("Not found", { status: 404 });
    const image = await sharp(await getStorage().get(key))
      .resize({ width: 800, height: 800, fit: "inside" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return new Response(new Uint8Array(image), {
      headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-robots-tag": "noindex" },
    });
  } catch (err) {
    log.error("order_art_failed", { orderId, err });
    return new Response("Not found", { status: 404 });
  }
}
