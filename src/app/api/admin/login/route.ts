import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { log } from "@/lib/logger";
import { startAdminSession, verifyAdminCredentials } from "@/server/admin/auth";
import { route } from "@/server/http";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { assertSameOrigin, clientIp, readJson } from "@/server/security/request";

export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().max(200).default(""), password: z.string().min(1).max(200) });

export const POST = route("admin.login", async (req) => {
  assertSameOrigin(req);
  const ip = clientIp(req);
  await enforceRateLimit(`admin-login:ip:${ip}`, 10, 3600);
  const { email, password } = Body.parse(await readJson(req));
  const session = await verifyAdminCredentials(email, password);
  if (!session) {
    log.warn("admin_login_failed", { ip });
    throw new AppError("BAD_CREDENTIALS", "Incorrect email or password.", 401);
  }
  await startAdminSession(session);
  log.info("admin_login", { email: session.email });
  return NextResponse.json({ ok: true });
});
