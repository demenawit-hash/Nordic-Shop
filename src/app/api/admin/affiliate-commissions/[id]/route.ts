import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/admin/auth";
import { CommissionActionSchema, applyCommissionAction } from "@/server/affiliates/service";
import { route } from "@/server/http";
import { assertSameOrigin, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

/** Approve, un-approve or reverse one commission (paying goes through a payout). */
export const POST = route("admin.affiliate.commission", async (req, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { action, reason } = CommissionActionSchema.parse(await readJson(req));
  await applyCommissionAction(id, action, action === "reverse" ? `${reason || "Reversed by admin"} (${admin.email})` : reason);
  return NextResponse.json({ ok: true });
});
