import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/admin/auth";
import { PayoutSchema, recordPayout } from "@/server/affiliates/service";
import { route } from "@/server/http";
import { assertSameOrigin, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

/** Records a manual payment to the partner and marks the chosen commissions paid. */
export const POST = route("admin.affiliate.payout", async (req, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const payout = await recordPayout(id, PayoutSchema.parse(await readJson(req)), admin.email);
  return NextResponse.json({ id: payout.id, amountCents: payout.amountCents }, { status: 201 });
});
