import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/server/admin/auth";
import { approveOutputManually, queueAdminRegeneration } from "@/server/generation/pipeline";
import { route } from "@/server/http";
import { enqueueArtwork } from "@/server/jobs";
import { assertSameOrigin, readJson } from "@/server/security/request";
import { log } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve_output"), outputId: z.string().uuid() }),
  z.object({ action: z.literal("regenerate") }),
]);

export const POST = route("admin.artworks.action", async (req, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const body = Body.parse(await readJson(req));
  log.info("admin_artwork_action", { admin: admin.email, artworkId: id, action: body.action });
  if (body.action === "approve_output") await approveOutputManually(id, body.outputId);
  else {
    await queueAdminRegeneration(id);
    await enqueueArtwork(id);
  }
  return NextResponse.json({ ok: true });
});
