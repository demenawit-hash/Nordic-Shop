import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors";
import { route } from "@/server/http";
import { getCustomerOrder } from "@/server/orders/service";
import { getSessionProfileId } from "@/server/session/customer";

export const dynamic = "force-dynamic";

/** Polled by the success page until the webhook has confirmed payment. */
export const GET = route("orders.get", async (_req, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const order = await getCustomerOrder(id, await getSessionProfileId());
  if (!order) throw new AppError("NOT_FOUND", "Order not found.", 404);
  return NextResponse.json(order, { headers: { "cache-control": "no-store" } });
});
