import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/admin/auth";
import { UpdatePartnerSchema, updatePartner } from "@/server/affiliates/service";
import { route } from "@/server/http";
import { assertSameOrigin, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

export const POST = route("admin.affiliate.update", async (req, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  await requireAdmin();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await updatePartner(id, UpdatePartnerSchema.parse(await readJson(req)));
  return NextResponse.json({ ok: true });
});
