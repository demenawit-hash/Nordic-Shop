import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { route } from "@/server/http";
import { CreateUploadSchema, createUpload } from "@/server/pets/service";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { assertSameOrigin, clientIp, readJson } from "@/server/security/request";
import { ensureProfile } from "@/server/session/customer";
import { z } from "zod";

export const dynamic = "force-dynamic";

const Body = CreateUploadSchema.extend({ utm: z.record(z.string().max(200)).optional() });

/** Step 1 of upload: returns a short-lived signed URL the browser PUTs the file to. */
export const POST = route("uploads.create", async (req) => {
  assertSameOrigin(req);
  const env = getEnv();
  await enforceRateLimit(`upload:ip:${clientIp(req)}`, env.UPLOAD_RATE_LIMIT_PER_IP_PER_HOUR);
  const body = Body.parse(await readJson(req));
  const profileId = await ensureProfile(body.utm ?? null);
  const result = await createUpload(profileId, body);
  return NextResponse.json({ ...result, profileId });
});
