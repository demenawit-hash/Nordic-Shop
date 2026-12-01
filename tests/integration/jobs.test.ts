import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { ProviderError } from "@/lib/errors";
import { setAiForTesting } from "@/server/ai";
import { MockImageGenerationProvider } from "@/server/ai/mock";
import { getGenerationUsage } from "@/server/artworks/service";
import { artworks, generations, pets, profiles } from "@/server/db/schema";
import { runPipelineWithRetries } from "@/server/jobs";
import { completeUpload, createUpload } from "@/server/pets/service";
import { getStorage } from "@/server/storage";
import { makeTestPhoto, setupTestEnv, teardownTestEnv } from "../helpers";

describe("job runner", () => {
  afterEach(teardownTestEnv);

  it("records why a rejected submission failed, without using up a free portrait", async () => {
    const ctx = await setupTestEnv();
    class Rejected extends MockImageGenerationProvider {
      async generate(): Promise<never> {
        throw new ProviderError("fal", "HTTP 403: User is locked. Reason: Exhausted balance.", false, 403);
      }
    }
    setAiForTesting({ generator: new Rejected() });

    const [p] = await ctx.db.insert(profiles).values({}).returning();
    const photo = await makeTestPhoto();
    const { petId } = await createUpload(p!.id, { contentType: "image/jpeg", size: photo.length });
    const pet = await ctx.db.query.pets.findFirst({ where: eq(pets.id, petId) });
    await getStorage().put(pet!.uploadKey, photo, "image/jpeg");
    await completeUpload(p!.id, petId);
    const [art] = await ctx.db
      .insert(artworks)
      .values({
        profileId: p!.id,
        petId,
        characterId: (await ctx.db.query.characters.findFirst())!.id,
        recipeId: (await ctx.db.query.characterRecipes.findFirst())!.id,
        shareToken: "t".repeat(24),
      })
      .returning();

    expect(await runPipelineWithRetries(art!.id)).toEqual({ status: "failed" });
    const row = await ctx.db.query.artworks.findFirst({ where: eq(artworks.id, art!.id) });
    expect(row!.failureReason).toMatch(/403.*Exhausted balance/);
    const gens = await ctx.db.query.generations.findMany({ where: eq(generations.artworkId, art!.id) });
    expect(gens.every((g) => g.status === "failed" && g.error?.includes("403"))).toBe(true);
    expect(await getGenerationUsage(p!.id)).toMatchObject({ used: 0, inProgress: 0 });
  });
});
