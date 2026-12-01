import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/server/admin/auth";
import { setPartnerActive } from "@/server/affiliates/service";
import { route } from "@/server/http";
import { assertSameOrigin, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

const Body = z.object({ active: z.boolean() }).strict();

export const POST = route("admin.affiliate.active", async (req, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  await requireAdmin();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await setPartnerActive(id, Body.parse(await readJson(req)).active);
  return NextResponse.json({ ok: true });
});
