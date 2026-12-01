import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/admin/auth";
import { CreatePartnerSchema, createPartner } from "@/server/affiliates/service";
import { route } from "@/server/http";
import { assertSameOrigin, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

export const POST = route("admin.affiliate.create", async (req) => {
  assertSameOrigin(req);
  await requireAdmin();
  const partner = await createPartner(CreatePartnerSchema.parse(await readJson(req)));
  return NextResponse.json({ id: partner.id, code: partner.code }, { status: 201 });
});
