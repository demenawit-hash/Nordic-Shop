import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { CreateArtworkSchema, createArtwork } from "@/server/artworks/service";
import { route } from "@/server/http";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { assertSameOrigin, clientIp, readJson, verifyTurnstile } from "@/server/security/request";
import { getSessionProfileId } from "@/server/session/customer";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // inline job runner keeps working after the response (Vercel `after`)

export const POST = route("artworks.create", async (req) => {
  assertSameOrigin(req);
  const env = getEnv();
  const ip = clientIp(req);
  const profileId = await getSessionProfileId();
  if (!profileId) throw new AppError("NO_SESSION", "Your session expired. Please upload your photo again.", 401);
  const body = CreateArtworkSchema.parse(await readJson(req));
  if (!(await verifyTurnstile(body.turnstileToken, ip))) throw new AppError("CAPTCHA", "Please confirm you're human and try again.", 403);
  await enforceRateLimit(`gen:ip:${ip}`, env.GENERATION_RATE_LIMIT_PER_IP_PER_HOUR);
  const art = await createArtwork(profileId, body);
  return NextResponse.json({ artworkId: art.id, shareToken: art.shareToken }, { status: 201 });
});
