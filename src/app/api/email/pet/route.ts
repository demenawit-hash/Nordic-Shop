import { eq } from "drizzle-orm";
import sharp from "sharp";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/logger";
import { getDb } from "@/server/db/client";
import { orderItems } from "@/server/db/schema";
import { verifyPetPhotoToken } from "@/server/email/assets";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";

/**
 * The customer's own pet photo for email hero images (signed link, see
 * server/email/assets.ts). Anything missing, e.g. a photo removed under the
 * retention policy, falls back to the brand banner so the email never shows
 * a broken image.
 */
export async function GET(req: Request) {
  const fallback = Response.redirect(`${getEnv().APP_URL.replace(/\/$/, "")}/email/banner.jpg`, 302);
  const orderId = verifyPetPhotoToken(new URL(req.url).searchParams.get("t"));
  if (!orderId) return fallback;
  try {
    const db = await getDb();
    const item = await db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId), with: { artwork: { with: { pet: true } } } });
    const key = item?.artwork.pet.imageKey;
    const storage = getStorage();
    if (!key || !(await storage.exists(key))) return fallback;
    const hero = await sharp(await storage.get(key))
      .rotate()
      .resize({ width: 1200, height: 720, fit: "cover", position: "attention" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return new Response(new Uint8Array(hero), {
      headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-robots-tag": "noindex" },
    });
  } catch (err) {
    log.error("email_pet_photo_failed", { orderId, err });
    return fallback;
  }
}
