import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors";
import { track } from "@/server/analytics";
import { route } from "@/server/http";
import { completeUpload } from "@/server/pets/service";
import { assertSameOrigin, clientIp, readJson, verifyTurnstile } from "@/server/security/request";
import { getSessionProfileId } from "@/server/session/customer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Step 2 of upload: server-side decode, normalization, EXIF stripping and suitability check. */
export const POST = route("uploads.complete", async (req, ctx: { params: Promise<{ petId: string }> }) => {
  assertSameOrigin(req);
  const { petId } = await ctx.params;
  const profileId = await getSessionProfileId();
  if (!profileId) throw new AppError("NO_SESSION", "Your session expired. Please upload your photo again.", 401);
  const body = await readJson<{ turnstileToken?: string }>(req).catch(() => ({}) as { turnstileToken?: string });
  if (!(await verifyTurnstile(body.turnstileToken, clientIp(req)))) throw new AppError("CAPTCHA", "Please confirm you're human and try again.", 403);
  const result = await completeUpload(profileId, petId);
  await track(result.passed ? "quality_check_passed" : "quality_check_failed", profileId, {
    pet_type: result.passed ? result.species : undefined,
    reason: result.passed ? undefined : result.reason,
  });
  return NextResponse.json(result);
});
