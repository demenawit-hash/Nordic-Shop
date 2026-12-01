import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors";
import { log } from "@/lib/logger";
import { requireAdmin } from "@/server/admin/auth";
import { getDb } from "@/server/db/client";
import { orderEvents, orderItems, orders } from "@/server/db/schema";
import { route } from "@/server/http";
import { sha256 } from "@/server/images/render";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";

/**
 * Download the exact print master pinned to this order. The file hash is
 * verified against the snapshot taken at payment time.
 */
export const GET = route("admin.orders.print", async (_req, ctx: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const db = await getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, id) });
  const item = await db.query.orderItems.findFirst({ where: eq(orderItems.orderId, id) });
  if (!order || !item) throw new AppError("NOT_FOUND", "Order not found", 404);
  const storage = getStorage();
  const file = await storage.get(item.printKey);
  if (sha256(file) !== item.printSha256) {
    log.error("print_file_hash_mismatch", { orderId: id, key: item.printKey });
    throw new AppError("PRINT_FILE_MISMATCH", "Print file does not match the paid artwork. Do not print; check the artwork.", 409);
  }
  await db.insert(orderEvents).values({ orderId: id, type: "print_file_downloaded", actor: `admin:${admin.email}` });
  const url = await storage.signedUrl(item.printKey, 300, { downloadName: `order-${order.orderNumber}-A3-print.jpg` });
  return NextResponse.redirect(url, 302);
});
