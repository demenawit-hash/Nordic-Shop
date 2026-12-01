import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { setNotifyEmail } from "@/server/artworks/service";
import { notifyReady } from "@/server/generation/pipeline";
import { route } from "@/server/http";
import { assertSameOrigin, readJson } from "@/server/security/request";
import { getSessionProfileId } from "@/server/session/customer";

export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().trim().toLowerCase().email("Please enter a valid email").max(200) });

/** Customer asks to receive their portrait link by email. */
export const POST = route("artworks.notify", async (req, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  const profileId = await getSessionProfileId();
  if (!profileId) throw new AppError("NO_SESSION", "Your session expired.", 401);
  const { email } = Body.parse(await readJson(req));
  const art = await setNotifyEmail(id, profileId, email);
  if (art.status === "ready") await notifyReady(id);
  return NextResponse.json({ ok: true });
});
