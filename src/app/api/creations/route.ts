import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { getGenerationUsage, listCreations } from "@/server/artworks/service";
import { route } from "@/server/http";
import { getSessionProfileId } from "@/server/session/customer";

export const dynamic = "force-dynamic";

/** The current guest's creations and remaining free generations. Only ever the caller's own artworks. */
export const GET = route("creations.list", async () => {
  const profileId = await getSessionProfileId();
  if (!profileId) {
    const limit = getEnv().MAX_GENERATIONS_PER_SESSION;
    return NextResponse.json({ creations: [], usage: { used: 0, inProgress: 0, limit, remaining: limit } }, { headers: { "cache-control": "no-store" } });
  }
  const [creations, usage] = await Promise.all([listCreations(profileId), getGenerationUsage(profileId)]);
  return NextResponse.json({ creations, usage }, { headers: { "cache-control": "no-store" } });
});
