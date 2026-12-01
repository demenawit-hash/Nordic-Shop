import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { artworks, characterRecipes, generationOutputs, generations, pets, profiles } from "@/server/db/schema";
import { getStorage } from "@/server/storage";
import { makeBlurryPhoto, makeTestPhoto, setupTestEnv, teardownTestEnv } from "../helpers";

vi.mock("@/server/jobs", () => ({ enqueueArtwork: vi.fn(async () => undefined), sweepStaleArtworks: vi.fn(async () => 0) }));

const { createUpload, completeUpload } = await import("@/server/pets/service");
const { createArtwork, getArtworkView, getGenerationUsage, listCreations } = await import("@/server/artworks/service");
const { runArtworkPipeline, approveOutputManually, queueAdminRegeneration } = await import("@/server/generation/pipeline");
const { setAiForTesting } = await import("@/server/ai");
const { MockImageGenerationProvider } = await import("@/server/ai/mock");
const { ProviderError } = await import("@/lib/errors");
type GenerationInput = import("@/server/ai/types").GenerationInput;

async function newProfile(db: Awaited<ReturnType<typeof setupTestEnv>>["db"]) {
  const [p] = await db.insert(profiles).values({}).returning();
  return p!.id;
}

async function uploadPhoto(profileId: string, photo: Buffer) {
  const { petId } = await createUpload(profileId, { contentType: "image/jpeg", size: photo.length, name: "Max" });
  const db = (await import("@/server/db/client")).getDb;
  const pet = await (await db()).query.pets.findFirst({ where: eq(pets.id, petId) });
  await getStorage().put(pet!.uploadKey, photo, "image/jpeg");
  return completeUpload(profileId, petId);
}

describe("upload → validation", () => {
  let ctx: Awaited<ReturnType<typeof setupTestEnv>>;
  beforeEach(async () => (ctx = await setupTestEnv()));
  afterEach(teardownTestEnv);

  it("normalizes, strips EXIF/GPS and passes a good photo", async () => {
    const profileId = await newProfile(ctx.db);
    const res = await uploadPhoto(profileId, await makeTestPhoto());
    expect(res.passed).toBe(true);
    const pet = await ctx.db.query.pets.findFirst({ where: eq(pets.id, res.petId) });
    expect(pet!.validationStatus).toBe("passed");
    const normalized = await getStorage().get(pet!.imageKey!);
    const meta = await sharp(normalized).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
    // raw upload (which may contain GPS) is deleted
    expect(await getStorage().exists(pet!.uploadKey)).toBe(false);
  });

  it("rejects a blurry photo with a friendly message", async () => {
    const profileId = await newProfile(ctx.db);
    const res = await uploadPhoto(profileId, await makeBlurryPhoto());
    expect(res.passed).toBe(false);
    if (!res.passed) expect(res.message).toMatch(/blurry/i);
  });

  it("rejects non-image bytes", async () => {
    const profileId = await newProfile(ctx.db);
    const res = await uploadPhoto(profileId, Buffer.from("this is not an image at all, just text"));
    expect(res.passed).toBe(false);
  });

  it("rejects files over the size limit before upload", async () => {
    const profileId = await newProfile(ctx.db);
    await expect(createUpload(profileId, { contentType: "image/jpeg", size: 50 * 1024 * 1024 })).rejects.toThrow();
    await expect(createUpload(profileId, { contentType: "application/pdf", size: 100 })).rejects.toThrow();
  });
});

describe("generation pipeline", () => {
  let ctx: Awaited<ReturnType<typeof setupTestEnv>>;
  afterEach(teardownTestEnv);

  async function readyArtwork() {
    const profileId = await newProfile(ctx.db);
    const up = await uploadPhoto(profileId, await makeTestPhoto());
    const art = await createArtwork(profileId, { petId: up.petId, characterSlug: "royal-king" });
    return { profileId, art };
  }

  it("generates, evaluates, upscales and renders an A3 print master", async () => {
    ctx = await setupTestEnv();
    const { profileId, art } = await readyArtwork();
    const result = await runArtworkPipeline(art.id);
    expect(result.status).toBe("ready");

    const row = await ctx.db.query.artworks.findFirst({ where: eq(artworks.id, art.id) });
    expect(row!.selectedOutputId).toBeTruthy();
    const out = await ctx.db.query.generationOutputs.findFirst({ where: eq(generationOutputs.id, row!.selectedOutputId!) });
    expect(out!.passed).toBe(true);
    // A3 at 300 DPI
    expect(out!.printWidth).toBe(3508);
    expect(out!.printHeight).toBe(4961);
    expect(out!.printDpi).toBeGreaterThanOrEqual(200);
    expect(out!.printSha256).toMatch(/^[a-f0-9]{64}$/);
    const print = await sharp(await getStorage().get(out!.printKey!)).metadata();
    expect(print.density).toBe(300);
    const preview = await sharp(await getStorage().get(out!.previewKey!)).metadata();
    expect(preview.width).toBeLessThanOrEqual(1080);

    const view = await getArtworkView(art.id, { profileId });
    expect(view!.status).toBe("ready");
    expect(view!.previewUrl).toContain("/api/files?");

    // single generation, no retry
    const gens = await ctx.db.query.generations.findMany({ where: eq(generations.artworkId, art.id) });
    expect(gens).toHaveLength(1);
  });

  it("is idempotent: running twice does not generate again", async () => {
    ctx = await setupTestEnv();
    const { art } = await readyArtwork();
    await runArtworkPipeline(art.id);
    await runArtworkPipeline(art.id);
    const gens = await ctx.db.query.generations.findMany({ where: eq(generations.artworkId, art.id) });
    expect(gens).toHaveLength(1);
  });

  it("retries exactly once when the first result fails quality checks", async () => {
    ctx = await setupTestEnv({ MOCK_EVAL_MODE: "fail_first" });
    const { art } = await readyArtwork();
    const result = await runArtworkPipeline(art.id);
    expect(result.status).toBe("ready");
    const gens = await ctx.db.query.generations.findMany({ where: eq(generations.artworkId, art.id) });
    expect(gens.map((g) => g.trigger).sort()).toEqual(["auto", "auto_retry"]);
  });

  it("goes to manual review when both attempts fail, and admin can approve", async () => {
    ctx = await setupTestEnv({ MOCK_EVAL_MODE: "fail_all" });
    const { art } = await readyArtwork();
    const result = await runArtworkPipeline(art.id);
    expect(result.status).toBe("needs_review");
    const gens = await ctx.db.query.generations.findMany({ where: eq(generations.artworkId, art.id) });
    expect(gens).toHaveLength(2);

    const outs = await ctx.db.query.generationOutputs.findMany({ where: eq(generationOutputs.artworkId, art.id) });
    await approveOutputManually(art.id, outs[0]!.id);
    const row = await ctx.db.query.artworks.findFirst({ where: eq(artworks.id, art.id) });
    expect(row!.status).toBe("ready");
    expect(row!.selectedOutputId).toBe(outs[0]!.id);
  });

  it("admin regeneration adds a new attempt and finalizes it", async () => {
    ctx = await setupTestEnv();
    const { art } = await readyArtwork();
    await runArtworkPipeline(art.id);
    await queueAdminRegeneration(art.id);
    const res = await runArtworkPipeline(art.id);
    expect(res.status).toBe("ready");
    const gens = await ctx.db.query.generations.findMany({ where: eq(generations.artworkId, art.id) });
    expect(gens).toHaveLength(2);
    const row = await ctx.db.query.artworks.findFirst({ where: eq(artworks.id, art.id) });
    const out = await ctx.db.query.generationOutputs.findFirst({ where: eq(generationOutputs.id, row!.selectedOutputId!) });
    expect(out!.generationId).toBe(gens.find((g) => g.trigger === "admin")!.id);
  });

  it("admin regeneration uses the character's current recipe, not the artwork's original one", async () => {
    ctx = await setupTestEnv();
    const { art } = await readyArtwork();
    await runArtworkPipeline(art.id);
    const old = await ctx.db.query.characterRecipes.findFirst({ where: eq(characterRecipes.id, art.recipeId) });
    await ctx.db.update(characterRecipes).set({ active: false }).where(eq(characterRecipes.id, old!.id));
    const [next] = await ctx.db
      .insert(characterRecipes)
      .values({ ...old!, id: undefined, version: old!.version + 1, model: "newer-model", promptTemplate: "new prompt for {species}", active: true })
      .returning();
    await queueAdminRegeneration(art.id);
    const gen = await ctx.db.query.generations.findFirst({ where: eq(generations.artworkId, art.id), orderBy: (g, { desc }) => desc(g.attempt) });
    expect(gen).toMatchObject({ trigger: "admin", recipeId: next!.id, model: "newer-model", prompt: "new prompt for pet" });
    const row = await ctx.db.query.artworks.findFirst({ where: eq(artworks.id, art.id) });
    expect(row!.recipeId).toBe(next!.id);
  });

  it("marks the attempt failed on a permanent provider failure and fails the artwork", async () => {
    ctx = await setupTestEnv();
    class AlwaysFails extends MockImageGenerationProvider {
      async getStatus() {
        return { status: "failed" as const, error: "422 invalid input", retryable: false };
      }
    }
    setAiForTesting({ generator: new AlwaysFails() });
    const { art } = await readyArtwork();
    const res = await runArtworkPipeline(art.id);
    expect(res.status).toBe("failed");
    const gens = await ctx.db.query.generations.findMany({ where: eq(generations.artworkId, art.id) });
    expect(gens.every((g) => g.status === "failed")).toBe(true);
  });

  it("throws transient provider errors so the job runner retries, then resumes without resubmitting", async () => {
    ctx = await setupTestEnv();
    let calls = 0;
    let submits = 0;
    class Flaky extends MockImageGenerationProvider {
      async generate(input: GenerationInput) {
        submits++;
        return super.generate(input);
      }
      async getStatus(id: string) {
        calls++;
        if (calls === 1) throw new ProviderError("mock", "503 upstream", true);
        return super.getStatus(id);
      }
    }
    setAiForTesting({ generator: new Flaky() });
    const { art } = await readyArtwork();
    await expect(runArtworkPipeline(art.id)).rejects.toThrow(/503/);
    const res = await runArtworkPipeline(art.id);
    expect(res.status).toBe("ready");
    expect(submits).toBe(1);
  });

  it("allows 8 free generations by default", async () => {
    ctx = await setupTestEnv();
    const profileId = await newProfile(ctx.db);
    expect(await getGenerationUsage(profileId)).toEqual({ used: 0, inProgress: 0, limit: 8, remaining: 8 });
  });

  it("counts only successful generations towards the limit, and numbers them in order", async () => {
    ctx = await setupTestEnv({ MAX_GENERATIONS_PER_SESSION: "2" });
    const profileId = await newProfile(ctx.db);
    const up = await uploadPhoto(profileId, await makeTestPhoto());

    const first = await createArtwork(profileId, { petId: up.petId, characterSlug: "royal-king" });
    expect(await getGenerationUsage(profileId)).toMatchObject({ used: 0, inProgress: 1, remaining: 1 });
    await runArtworkPipeline(first.id);
    expect(await getGenerationUsage(profileId)).toMatchObject({ used: 1, inProgress: 0, remaining: 1 });

    // A failed generation releases its slot and gets no number.
    class AlwaysFails extends MockImageGenerationProvider {
      async getStatus() {
        return { status: "failed" as const, error: "422 invalid input", retryable: false };
      }
    }
    setAiForTesting({ generator: new AlwaysFails() });
    const failed = await createArtwork(profileId, { petId: up.petId, characterSlug: "viking-warrior" });
    expect((await runArtworkPipeline(failed.id)).status).toBe("failed");
    expect(await getGenerationUsage(profileId)).toMatchObject({ used: 1, remaining: 1 });

    setAiForTesting({});
    const second = await createArtwork(profileId, { petId: up.petId, characterSlug: "general" });
    await runArtworkPipeline(second.id);
    expect(await getGenerationUsage(profileId)).toMatchObject({ used: 2, inProgress: 0, remaining: 0 });

    const rows = await ctx.db.query.artworks.findMany({ where: eq(artworks.profileId, profileId) });
    expect(Object.fromEntries(rows.map((r) => [r.id, r.generationNumber]))).toEqual({ [first.id]: 1, [failed.id]: null, [second.id]: 2 });

    // The limit only blocks new generations; everything already made stays available.
    await expect(createArtwork(profileId, { petId: up.petId, characterSlug: "medieval-lady" })).rejects.toThrow(/created 2 portraits/);
    const creations = await listCreations(profileId);
    expect(creations.map((c) => c.id)).toEqual([first.id, second.id]);
    expect(creations.every((c) => c.status === "ready" && c.previewUrl && c.thumbUrl)).toBe(true);
    expect(await getArtworkView(first.id, { profileId })).not.toBeNull();
  });

  it("reserves a slot for in-progress generations so they can't overshoot the limit", async () => {
    ctx = await setupTestEnv({ MAX_GENERATIONS_PER_SESSION: "2" });
    const profileId = await newProfile(ctx.db);
    const up = await uploadPhoto(profileId, await makeTestPhoto());
    await createArtwork(profileId, { petId: up.petId, characterSlug: "royal-king" });
    await createArtwork(profileId, { petId: up.petId, characterSlug: "viking-warrior" });
    await expect(createArtwork(profileId, { petId: up.petId, characterSlug: "general" })).rejects.toThrow(/created 2 portraits/);
  });

  it("never exceeds the limit under concurrent requests", async () => {
    ctx = await setupTestEnv({ MAX_GENERATIONS_PER_SESSION: "3" });
    const profileId = await newProfile(ctx.db);
    const up = await uploadPhoto(profileId, await makeTestPhoto());
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => createArtwork(profileId, { petId: up.petId, characterSlug: "royal-king" })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const rows = await ctx.db.query.artworks.findMany({ where: eq(artworks.profileId, profileId) });
    expect(rows).toHaveLength(3);
  });

  it("does not create a second artwork when the same request is retried", async () => {
    ctx = await setupTestEnv();
    const profileId = await newProfile(ctx.db);
    const up = await uploadPhoto(profileId, await makeTestPhoto());
    const requestId = crypto.randomUUID();
    const [a, b] = await Promise.all([
      createArtwork(profileId, { petId: up.petId, characterSlug: "royal-king", requestId }),
      createArtwork(profileId, { petId: up.petId, characterSlug: "royal-king", requestId }),
    ]);
    const c = await createArtwork(profileId, { petId: up.petId, characterSlug: "royal-king", requestId });
    expect(new Set([a.id, b.id, c.id]).size).toBe(1);
    const rows = await ctx.db.query.artworks.findMany({ where: eq(artworks.profileId, profileId) });
    expect(rows).toHaveLength(1);
    expect(await getGenerationUsage(profileId)).toMatchObject({ inProgress: 1, remaining: 7 });
  });

  it("counts an artwork sent to manual review, once, even after admin approval", async () => {
    ctx = await setupTestEnv({ MOCK_EVAL_MODE: "fail_all" });
    const { profileId, art } = await readyArtwork();
    expect((await runArtworkPipeline(art.id)).status).toBe("needs_review");
    expect(await getGenerationUsage(profileId)).toMatchObject({ used: 1, inProgress: 0 });
    const outs = await ctx.db.query.generationOutputs.findMany({ where: eq(generationOutputs.artworkId, art.id) });
    await approveOutputManually(art.id, outs[0]!.id);
    const row = await ctx.db.query.artworks.findFirst({ where: eq(artworks.id, art.id) });
    expect(row!.generationNumber).toBe(1);
    expect(await getGenerationUsage(profileId)).toMatchObject({ used: 1 });
  });

  it("lists only the guest's own creations", async () => {
    ctx = await setupTestEnv();
    const { art } = await readyArtwork();
    await runArtworkPipeline(art.id);
    const stranger = await newProfile(ctx.db);
    expect(await listCreations(stranger)).toEqual([]);
  });

  it("denies access to another customer's artwork", async () => {
    ctx = await setupTestEnv();
    const { art } = await readyArtwork();
    const stranger = await newProfile(ctx.db);
    expect(await getArtworkView(art.id, { profileId: stranger })).toBeNull();
    expect(await getArtworkView(art.id, { profileId: stranger, token: "wrong" })).toBeNull();
    expect(await getArtworkView(art.id, { profileId: stranger, token: art.shareToken })).not.toBeNull();
  });

  it("cannot generate from another customer's pet", async () => {
    ctx = await setupTestEnv();
    const owner = await newProfile(ctx.db);
    const up = await uploadPhoto(owner, await makeTestPhoto());
    const stranger = await newProfile(ctx.db);
    await expect(createArtwork(stranger, { petId: up.petId, characterSlug: "royal-king" })).rejects.toThrow();
  });
});
