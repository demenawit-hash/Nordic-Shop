import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { getArtworkView, isInProgress } from "@/server/artworks/service";
import { route } from "@/server/http";
import { sweepStaleArtworks } from "@/server/jobs";
import { getSessionProfileId } from "@/server/session/customer";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Polled by the artwork page while the portrait is being created. */
export const GET = route("artworks.get", async (req, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const token = new URL(req.url).searchParams.get("t");
  const view = await getArtworkView(id, { profileId: await getSessionProfileId(), token });
  if (!view) throw new AppError("NOT_FOUND", "We couldn't find this portrait.", 404);
  // Self-healing for the inline runner: requeue jobs that died mid-way.
  if (isInProgress(view.status) && getEnv().JOB_RUNNER === "inline") await sweepStaleArtworks();
  return NextResponse.json(view, { headers: { "cache-control": "no-store" } });
});
