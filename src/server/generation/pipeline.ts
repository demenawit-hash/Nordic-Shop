import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { ProviderError } from "@/lib/errors";
import { log } from "@/lib/logger";
import { getAi } from "@/server/ai";
import { downloadImage } from "@/server/ai/http";
import { track } from "@/server/analytics";
import { getDb } from "@/server/db/client";
import {
  artworks,
  characterRecipes,
  generationOutputs,
  generations,
  productVariants,
  profiles,
  type ArtworkStatus,
  type PrintSpec,
} from "@/server/db/schema";
import { sendSafely } from "@/server/email";
import { adminEmail, artworkReadyEmail } from "@/server/email/templates";
import { printPixelSize, renderPreview, renderPrint, renderThumb, sha256 } from "@/server/images/render";
import { getStorage, keys } from "@/server/storage";
import sharp from "sharp";

type Generation = typeof generations.$inferSelect;
type Output = typeof generationOutputs.$inferSelect;

export const TERMINAL: ArtworkStatus[] = ["ready", "needs_review", "failed"];
export const IN_PROGRESS: ArtworkStatus[] = ["queued", "generating", "evaluating", "finalizing"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setStatus(artworkId: string, status: ArtworkStatus, extra: Partial<typeof artworks.$inferInsert> = {}) {
  const db = await getDb();
  await db.update(artworks).set({ status, ...extra }).where(eq(artworks.id, artworkId));
}

/**
 * Move an artwork to a finished state (ready / needs_review) and, the first
 * time, count it as one of the guest's generations. Both happen in one
 * transaction under the guest's profile lock (the same lock createArtwork
 * takes), so the limit check never sees a finished-but-uncounted artwork.
 */
async function completeArtwork(artworkId: string, set: Partial<typeof artworks.$inferInsert>) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [art] = await tx.select({ profileId: artworks.profileId }).from(artworks).where(eq(artworks.id, artworkId));
    if (!art) throw new Error(`artwork ${artworkId} not found`);
    await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, art.profileId)).for("update");
    const [updated] = await tx
      .update(artworks)
      .set({
        ...set,
        generationNumber: sql`coalesce(${artworks.generationNumber}, (select coalesce(max(a2.generation_number), 0) + 1 from artworks a2 where a2.profile_id = ${art.profileId}))`,
      })
      .where(eq(artworks.id, artworkId))
      .returning({ generationNumber: artworks.generationNumber });
    return updated!.generationNumber;
  });
}

async function loadArtwork(artworkId: string) {
  const db = await getDb();
  return db.query.artworks.findFirst({
    where: eq(artworks.id, artworkId),
    with: { pet: true, character: true, recipe: true },
  });
}
type LoadedArtwork = NonNullable<Awaited<ReturnType<typeof loadArtwork>>>;

export function buildPrompt(template: string, species: string) {
  const s = species === "dog" || species === "cat" ? species : "pet";
  return template.replaceAll("{species}", s);
}

export async function defaultPrintVariant() {
  const db = await getDb();
  const v = await db.query.productVariants.findFirst({ where: and(eq(productVariants.isDefault, true), eq(productVariants.active, true)) });
  if (!v) throw new Error("No default product variant configured (run db:seed)");
  return v;
}

/**
 * Submit (or resume) one generation attempt and store its raw output.
 * - Transient provider errors are thrown so the job runner retries.
 * - Permanent failures/timeouts mark the attempt failed and return null.
 */
async function produceOutput(art: LoadedArtwork, gen: Generation, source: Buffer): Promise<Output | null> {
  const db = await getDb();
  const env = getEnv();
  const { generator } = getAi();
  let current = gen;

  if (!current.providerJobId) {
    // Claim the submission so two concurrent runners don't both pay for it.
    const [claimed] = await db
      .update(generations)
      .set({ startedAt: new Date(), status: "pending" })
      .where(
        and(
          eq(generations.id, gen.id),
          isNull(generations.providerJobId),
          or(isNull(generations.startedAt), lt(generations.startedAt, new Date(Date.now() - 120_000))),
        ),
      )
      .returning();
    if (!claimed) throw new ProviderError("pipeline", "generation submission in progress elsewhere", true);
    const job = await generator.generate({
      sourceImage: source,
      prompt: current.prompt ?? "",
      model: current.model,
      aspectRatio: art.recipe.aspectRatio,
      params: art.recipe.params,
      seed: current.seed ?? 1,
      accentColor: art.character.accentColor,
    });
    const [updated] = await db.update(generations).set({ providerJobId: job.jobId, status: "submitted" }).where(eq(generations.id, gen.id)).returning();
    current = updated!;
  }

  const startedAt = current.startedAt?.getTime() ?? Date.now();
  const deadline = startedAt + env.GENERATION_TIMEOUT_SECONDS * 1000;
  let delay = 1500;
  for (;;) {
    const st = await generator.getStatus(current.providerJobId!);
    if (st.status === "completed") {
      const data = st.image.data ?? (st.image.url ? await downloadImage(generator.name, st.image.url) : null);
      if (!data) throw new ProviderError(generator.name, "completed without image", true);
      const png = await sharp(data).png().toBuffer({ resolveWithObject: true });
      const rawKey = keys.raw(art.id, current.attempt);
      await getStorage().put(rawKey, png.data, "image/png");
      const completedAt = new Date();
      await db
        .update(generations)
        .set({
          status: "succeeded",
          completedAt,
          durationMs: completedAt.getTime() - startedAt,
          costCents: sql`${generations.costCents} + ${st.costCents ?? 0}`,
        })
        .where(eq(generations.id, current.id));
      const [out] = await db
        .insert(generationOutputs)
        .values({ generationId: current.id, artworkId: art.id, rawKey, rawWidth: png.info.width, rawHeight: png.info.height })
        .onConflictDoNothing({ target: generationOutputs.generationId })
        .returning();
      return out ?? (await db.query.generationOutputs.findFirst({ where: eq(generationOutputs.generationId, current.id) })) ?? null;
    }
    if (st.status === "failed") {
      await db
        .update(generations)
        .set({ status: "failed", error: st.error.slice(0, 1000), completedAt: new Date() })
        .where(eq(generations.id, current.id));
      log.warn("generation_attempt_failed", { artworkId: art.id, generationId: current.id, error: st.error });
      return null;
    }
    if (Date.now() > deadline) {
      await generator.cancel(current.providerJobId!).catch(() => undefined);
      await db.update(generations).set({ status: "failed", error: "timeout", completedAt: new Date() }).where(eq(generations.id, current.id));
      log.warn("generation_attempt_timeout", { artworkId: art.id, generationId: current.id });
      return null;
    }
    await sleep(delay);
    delay = Math.min(delay * 1.5, 6000);
  }
}

async function evaluateOutput(art: LoadedArtwork, out: Output, gen: Generation, source: Buffer): Promise<Output> {
  const db = await getDb();
  const candidate = await getStorage().get(out.rawKey);
  const evaluation = await getAi().evaluator.evaluate({
    source,
    candidate,
    characterName: art.character.name,
    species: art.pet.species,
    attempt: gen.attempt,
  });
  const { costCents, ...stored } = evaluation;
  await db.update(generations).set({ costCents: sql`${generations.costCents} + ${costCents}` }).where(eq(generations.id, gen.id));
  const [updated] = await db
    .update(generationOutputs)
    .set({ evaluation: stored, passed: stored.passed })
    .where(eq(generationOutputs.id, out.id))
    .returning();
  log.info("generation_evaluated", { artworkId: art.id, generationId: gen.id, evaluator: stored.evaluator, passed: stored.passed, issues: stored.issues });
  return updated!;
}

/**
 * The print file for one product size. The default size is the print master
 * (see ensurePrintMaster); other sizes (e.g. A4) are rendered from the same
 * upscaled master the first time someone orders them, then reused.
 */
export async function ensureVariantPrint(
  output: { id: string; printKey: string | null; printSha256: string | null; upscaledKey: string | null },
  artworkId: string,
  attempt: number,
  variant: { sku: string; isDefault: boolean; printSpec: unknown },
): Promise<{ printKey: string; printSha256: string }> {
  // The customer can order before the background print step has finished (or after it failed).
  const master = output.printKey && output.printSha256 && output.upscaledKey ? output : await ensurePrintMaster(output.id);
  if (variant.isDefault) return { printKey: master.printKey!, printSha256: master.printSha256! };
  const storage = getStorage();
  const printKey = keys.print(artworkId, attempt, variant.sku);
  if (await storage.exists(printKey)) return { printKey, printSha256: sha256(await storage.get(printKey)) };
  const print = await renderPrint(await storage.get(master.upscaledKey!), variant.printSpec as PrintSpec, getEnv().MIN_PRINT_DPI);
  await storage.put(printKey, print.buffer, "image/jpeg");
  return { printKey, printSha256: print.sha256 };
}

/**
 * Show an output to the customer: preview + thumbnail straight from the
 * generated image, then mark the artwork ready. Takes a second or two; the
 * slow print master (ensurePrintMaster) is built afterwards.
 */
async function publishOutput(artworkId: string, outputId: string) {
  const db = await getDb();
  const storage = getStorage();
  const out = (await db.query.generationOutputs.findFirst({ where: eq(generationOutputs.id, outputId), with: { generation: true } }))!;
  if (!out.previewKey || !out.thumbKey) {
    const attempt = out.generation.attempt;
    const spec = (await defaultPrintVariant()).printSpec as PrintSpec;
    const raw = await storage.get(out.rawKey);
    const previewKey = keys.preview(artworkId, attempt);
    await storage.put(previewKey, await renderPreview(raw, spec), "image/webp");
    const thumbKey = keys.thumb(artworkId, attempt);
    await storage.put(thumbKey, await renderThumb(raw), "image/webp");
    await db.update(generationOutputs).set({ previewKey, thumbKey }).where(eq(generationOutputs.id, out.id));
  }
  return completeArtwork(artworkId, { status: "ready", selectedOutputId: outputId, completedAt: new Date(), failureReason: null });
}

/**
 * Upscale → A3 print master. Runs right after the artwork is shown, and again
 * from checkout if that hasn't finished. The output row stays locked while it
 * works, so a concurrent call waits and reuses the result instead of writing a
 * second, different file under the same key (orders pin the file's hash).
 */
export async function ensurePrintMaster(outputId: string): Promise<Output> {
  const db = await getDb();
  const env = getEnv();
  const storage = getStorage();
  // Read outside the transaction: the embedded test DB has a single connection.
  const variant = await defaultPrintVariant();
  const spec = variant.printSpec as PrintSpec;
  return db.transaction(async (tx) => {
    const [locked] = await tx.select().from(generationOutputs).where(eq(generationOutputs.id, outputId)).for("update");
    if (!locked) throw new Error(`output ${outputId} not found`);
    if (locked.printKey && locked.printSha256 && locked.upscaledKey) return locked;
    const [gen] = await tx.select({ attempt: generations.attempt }).from(generations).where(eq(generations.id, locked.generationId));
    const artworkId = locked.artworkId;
    const attempt = gen!.attempt;
    const set: Partial<typeof generationOutputs.$inferInsert> = {};

    let upscaledKey = locked.upscaledKey;
    if (!upscaledKey) {
      const { width, height, margin } = printPixelSize(spec);
      const innerW = width - 2 * margin;
      const innerH = height - 2 * margin;
      const { buffer: upscaled, costCents } = await getAi().upscaler.upscale(await storage.get(locked.rawKey), { targetWidth: innerW, targetHeight: innerH });
      // A 4x ESRGAN PNG is 30-60 MB, over the storage object limit. Keep only what the print
      // needs (cover-fit of the print area, so the effective DPI is unchanged) as a print-grade JPEG.
      const buffer = await sharp(upscaled)
        .resize({ width: innerW, height: innerH, fit: "outside", withoutEnlargement: true, kernel: "lanczos3" })
        .jpeg({ quality: 95, chromaSubsampling: "4:4:4", mozjpeg: true })
        .toBuffer();
      const meta = await sharp(buffer).metadata();
      upscaledKey = keys.upscaled(artworkId, attempt);
      await storage.put(upscaledKey, buffer, "image/jpeg");
      await tx.update(generations).set({ costCents: sql`${generations.costCents} + ${costCents}` }).where(eq(generations.id, locked.generationId));
      Object.assign(set, { upscaledKey, upscaledWidth: meta.width, upscaledHeight: meta.height });
    }

    const print = await renderPrint(await storage.get(upscaledKey), spec, env.MIN_PRINT_DPI);
    const printKey = keys.print(artworkId, attempt, variant.sku);
    await storage.put(printKey, print.buffer, "image/jpeg");
    Object.assign(set, { printKey, printWidth: print.width, printHeight: print.height, printDpi: print.effectiveDpi, printSha256: print.sha256 });
    const [updated] = await tx.update(generationOutputs).set(set).where(eq(generationOutputs.id, outputId)).returning();
    return updated!;
  });
}

/** Build the print master after the artwork is already shown; checkout retries it if this fails. */
async function preparePrintQuietly(artworkId: string, outputId: string) {
  try {
    await ensurePrintMaster(outputId);
  } catch (err) {
    log.error("print_master_failed", { artworkId, outputId, err });
  }
}

export async function artworkLink(art: { id: string; shareToken: string }) {
  return `${getEnv().APP_URL}/artwork/${art.id}?t=${art.shareToken}`;
}

export async function notifyReady(artworkId: string) {
  const db = await getDb();
  // Atomic claim so the email is sent at most once.
  const [art] = await db
    .update(artworks)
    .set({ readyEmailSentAt: new Date() })
    .where(and(eq(artworks.id, artworkId), isNull(artworks.readyEmailSentAt), sql`${artworks.notifyEmail} is not null`))
    .returning();
  if (!art?.notifyEmail) return;
  const full = await loadArtwork(artworkId);
  await sendSafely(artworkReadyEmail(art.notifyEmail, { link: await artworkLink(art), characterName: full!.character.name, petName: full!.pet.name }));
}

/**
 * Durable, idempotent artwork pipeline. Safe to call any number of times
 * (job retries, sweeper, duplicate triggers): every step checks persisted
 * state before doing paid work.
 */
export async function runArtworkPipeline(artworkId: string): Promise<{ status: ArtworkStatus }> {
  const db = await getDb();
  const env = getEnv();
  const art = await loadArtwork(artworkId);
  if (!art) throw new Error(`artwork ${artworkId} not found`);
  if (TERMINAL.includes(art.status)) return { status: art.status };
  if (!art.pet.imageKey) throw new Error("pet image missing");
  const t0 = Date.now();
  await setStatus(artworkId, art.status === "queued" ? "generating" : art.status);

  const source = await getStorage().get(art.pet.imageKey);
  let chosen: Output | null = null;

  for (let guard = 0; guard < 10 && !chosen; guard++) {
    const gens = await db.query.generations.findMany({ where: eq(generations.artworkId, artworkId), orderBy: asc(generations.attempt) });

    for (const gen of gens) {
      if (gen.status === "failed") continue;
      let out = await db.query.generationOutputs.findFirst({ where: eq(generationOutputs.generationId, gen.id) });
      if (!out) {
        await setStatus(artworkId, "generating");
        out = (await produceOutput(art, gen, source)) ?? undefined;
        if (!out) continue;
      }
      if (out.passed === null) {
        await setStatus(artworkId, "evaluating");
        out = await evaluateOutput(art, out, gen, source);
      }
      // Latest passing attempt wins (admin regenerations come last).
      if (out.passed) chosen = out;
    }
    if (chosen) break;

    const fresh = await db.query.generations.findMany({ where: eq(generations.artworkId, artworkId), orderBy: asc(generations.attempt) });
    gens.splice(0, gens.length, ...fresh);
    const autoCount = gens.filter((g) => g.trigger === "auto" || g.trigger === "auto_retry").length;
    const pendingExists = gens.some((g) => g.status === "pending" || g.status === "submitted");
    if (pendingExists || autoCount >= env.MAX_GENERATION_ATTEMPTS) break;

    const nextAttempt = (gens.at(-1)?.attempt ?? 0) + 1;
    await db
      .insert(generations)
      .values({
        artworkId,
        recipeId: art.recipeId,
        attempt: nextAttempt,
        trigger: autoCount === 0 ? "auto" : "auto_retry",
        provider: getAi().generator.name,
        model: art.recipe.model,
        recipeVersion: art.recipe.version,
        seed: Math.floor(Math.random() * 2_000_000_000),
        prompt: buildPrompt(art.recipe.promptTemplate, art.pet.species),
      })
      .onConflictDoNothing();
  }

  const allGens = await db.query.generations.findMany({ where: eq(generations.artworkId, artworkId) });
  const props = {
    artwork_id: artworkId,
    character: art.character.slug,
    pet_type: art.pet.species,
    generation_model: art.recipe.model,
    generation_cost: allGens.reduce((s, g) => s + g.costCents, 0),
    retry_used: allGens.length > 1,
  };

  if (!chosen) {
    const anyOutput = await db.query.generationOutputs.findFirst({ where: eq(generationOutputs.artworkId, artworkId) });
    const status: ArtworkStatus = anyOutput ? "needs_review" : "failed";
    // An image was produced and saved, so a reviewed artwork counts; a failed one doesn't.
    if (anyOutput) await completeArtwork(artworkId, { status, failureReason: "quality_check_failed" });
    else await setStatus(artworkId, status, { failureReason: "generation_failed" });
    await track("generation_failed", art.profileId, { ...props, generation_success: false, outcome: status });
    log.warn("artwork_not_ready", { artworkId, status });
    if (status === "needs_review" && env.ADMIN_NOTIFY_EMAIL) {
      await sendSafely(adminEmail(env.ADMIN_NOTIFY_EMAIL, "Artwork needs review", [`Artwork ${artworkId} failed automatic quality checks.`], `${env.APP_URL}/admin/artworks/${artworkId}`));
    }
    return { status };
  }

  await setStatus(artworkId, "finalizing");
  const generationNumber = await publishOutput(artworkId, chosen.id);
  await track("generation_completed", art.profileId, { ...props, generation_success: true, generation_time: Date.now() - t0, generation_number: generationNumber });
  await notifyReady(artworkId);
  // The customer already sees the portrait; the print file is only needed once they order.
  await preparePrintQuietly(artworkId, chosen.id);
  return { status: "ready" };
}

/** Admin: accept an output that failed automatic checks (manual review). */
export async function approveOutputManually(artworkId: string, outputId: string) {
  const db = await getDb();
  const out = await db.query.generationOutputs.findFirst({ where: and(eq(generationOutputs.id, outputId), eq(generationOutputs.artworkId, artworkId)) });
  if (!out) throw new Error("output not found for artwork");
  await setStatus(artworkId, "finalizing");
  await publishOutput(artworkId, outputId);
  await notifyReady(artworkId);
  await preparePrintQuietly(artworkId, outputId);
}

/** Admin: queue an additional generation attempt for an artwork. */
export async function queueAdminRegeneration(artworkId: string) {
  const db = await getDb();
  const art = await loadArtwork(artworkId);
  if (!art) throw new Error("artwork not found");
  // Regenerate with the character's current recipe, not the one the artwork was first made with:
  // a regeneration is usually asked for because that recipe produced a bad portrait.
  const recipe =
    (await db.query.characterRecipes.findFirst({
      where: and(eq(characterRecipes.characterId, art.characterId), eq(characterRecipes.active, true)),
      orderBy: (r, { desc }) => desc(r.version),
    })) ?? art.recipe;
  if (recipe.id !== art.recipeId) await db.update(artworks).set({ recipeId: recipe.id }).where(eq(artworks.id, artworkId));
  const last = await db.query.generations.findFirst({ where: eq(generations.artworkId, artworkId), orderBy: (g, { desc }) => desc(g.attempt) });
  await db.insert(generations).values({
    artworkId,
    recipeId: recipe.id,
    attempt: (last?.attempt ?? 0) + 1,
    trigger: "admin",
    provider: getAi().generator.name,
    model: recipe.model,
    recipeVersion: recipe.version,
    seed: Math.floor(Math.random() * 2_000_000_000),
    prompt: buildPrompt(recipe.promptTemplate, art.pet.species),
  });
  await setStatus(artworkId, "queued", { failureReason: null });
}

/** Artworks stuck in a non-terminal state (crashed worker, lost job). */
export async function findStaleArtworks(olderThanMinutes: number) {
  const db = await getDb();
  return db
    .select({ id: artworks.id })
    .from(artworks)
    .where(and(inArray(artworks.status, IN_PROGRESS), lt(artworks.updatedAt, new Date(Date.now() - olderThanMinutes * 60_000))))
    .limit(50);
}
