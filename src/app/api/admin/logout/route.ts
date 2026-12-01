import { NextResponse } from "next/server";
import { endAdminSession } from "@/server/admin/auth";
import { route } from "@/server/http";
import { assertSameOrigin } from "@/server/security/request";

export const POST = route("admin.logout", async (req) => {
  assertSameOrigin(req);
  await endAdminSession();
  return NextResponse.json({ ok: true });
});
