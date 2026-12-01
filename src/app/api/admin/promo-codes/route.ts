import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/admin/auth";
import { route } from "@/server/http";
import { CreatePromoSchema, createPromoCode } from "@/server/promo/service";
import { assertSameOrigin, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

export const POST = route("admin.promo.create", async (req) => {
  assertSameOrigin(req);
  await requireAdmin();
  const promo = await createPromoCode(CreatePromoSchema.parse(await readJson(req)));
  return NextResponse.json({ id: promo.id }, { status: 201 });
});
