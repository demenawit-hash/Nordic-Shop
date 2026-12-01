import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/server/admin/auth";
import { route } from "@/server/http";
import { applyAdminAction, repinOrderToCurrentArtwork, updateAdminOrderFields } from "@/server/orders/service";
import { ADMIN_ACTIONS, type AdminOrderAction } from "@/server/orders/state";
import { assertSameOrigin, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // re-pinning may have to build the print file

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.enum(Object.keys(ADMIN_ACTIONS) as [AdminOrderAction, ...AdminOrderAction[]]) }),
  z.object({ action: z.literal("repin") }),
  z.object({
    action: z.literal("update"),
    adminNotes: z.string().max(5000).nullable().optional(),
    adCostCents: z.number().int().min(0).max(1_000_000).nullable().optional(),
    feedback: z
      .object({
        wasGift: z.boolean().optional(),
        liked: z.enum(["loved", "liked", "neutral", "disliked"]).optional(),
        wouldBuyAgain: z.boolean().optional(),
        source: z.string().max(200).optional(),
        notes: z.string().max(2000).optional(),
      })
      .nullable()
      .optional(),
  }),
]);

export const POST = route("admin.orders.action", async (req, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const body = Body.parse(await readJson(req));
  const actor = `admin:${admin.email}`;
  if (body.action === "repin") await repinOrderToCurrentArtwork(id, actor);
  else if (body.action === "update") {
    const { action: _a, ...fields } = body;
    await updateAdminOrderFields(id, fields, actor);
  } else await applyAdminAction(id, body.action, actor);
  return NextResponse.json({ ok: true });
});
