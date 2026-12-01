import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { getDb, type DbOrTx } from "@/server/db/client";
import { artworks, characterRecipes, characters, generationOutputs, pets, profiles } from "@/server/db/schema";
import { enqueueArtwork } from "@/server/jobs";
import { IN_PROGRESS } from "@/server/generation/pipeline";
import { randomToken, safeEqual } from "@/server/security/signing";
import { getStorage } from "@/server/storage";
import { track } from "@/server/analytics";
import { characterSamples } from "@/config/character-samples";

export const CreateArtworkSchema = z.object({
  petId: z.string().uuid(),
  characterSlug: z.string().min(1).max(40),
  turnstileToken: z.string().optional(),
  /** Generated once per "Generate" click and re-sent on retries, so a retried request never creates a second artwork. */
  requestId: z.string().uuid().optional(),
});

export async function listActiveCharacters() {
  const db = await getDb();
  return db.query.characters.findMany({
    where: eq(characters.active, true),
    orderBy: (c, { asc }) => asc(c.sortOrder),
    columns: { id: true, slug: true, name: true, tagline: true, presentation: true, cardImage: true, accentColor: true },
  });
}

export type GenerationUsage = { used: number; inProgress: number; limit: number; remaining: number };

/**
 * Free-generation allowance. `used` counts artworks that produced an image
 * (they hold a generation number); in-progress artworks reserve a slot until
 * they either succeed (and get a number) or fail (and release it).
 */
export async function getGenerationUsage(profileId: string, db?: DbOrTx): Promise<GenerationUsage> {
  const conn = db ?? (await getDb());
  const [row] = await conn
    .select({
      used: sql<number>`count(*) filter (where ${artworks.generationNumber} is not null)`,
      inProgress: sql<number>`count(*) filter (where ${artworks.generationNumber} is null and ${inArray(artworks.status, IN_PROGRESS)})`,
    })
    .from(artworks)
    .where(eq(artworks.profileId, profileId));
  const used = Number(row?.used ?? 0);
  const inProgress = Number(row?.inProgress ?? 0);
  const limit = getEnv().MAX_GENERATIONS_PER_SESSION;
  return { used, inProgress, limit, remaining: Math.max(0, limit - used - inProgress) };
}

export function generationLimitMessage(limit: number) {
  return `You've created ${limit} portraits. Choose your favourite and turn it into wall art.`;
}

export async function createArtwork(profileId: string, input: { petId: string; characterSlug: string; requestId?: string }) {
  const db = await getDb();

  const pet = await db.query.pets.findFirst({ where: and(eq(pets.id, input.petId), eq(pets.profileId, profileId)) });
  if (!pet) throw new AppError("NOT_FOUND", "Please upload your pet's photo first.", 404);
  if (pet.validationStatus !== "passed") throw new AppError("PHOTO_NOT_VALID", "Please upload a clearer photo where your pet is clearly visible.");

  const character = await db.query.characters.findFirst({ where: and(eq(characters.slug, input.characterSlug), eq(characters.active, true)) });
  if (!character) throw new AppError("NOT_FOUND", "That character isn't available.", 404);
  const recipe = await db.query.characterRecipes.findFirst({
    where: and(eq(characterRecipes.characterId, character.id), eq(characterRecipes.active, true)),
    orderBy: desc(characterRecipes.version),
  });
  if (!recipe) throw new AppError("NOT_AVAILABLE", "That character isn't available right now.", 503, `no active recipe for ${character.slug}`);

  const { art, created } = await db.transaction(async (tx) => {
    // Serialize this guest's generation requests so parallel clicks can't both pass the limit check.
    await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, profileId)).for("update");
    if (input.requestId) {
      const existing = await tx.query.artworks.findFirst({ where: and(eq(artworks.profileId, profileId), eq(artworks.clientRequestId, input.requestId)) });
      if (existing) return { art: existing, created: false };
    }
    const usage = await getGenerationUsage(profileId, tx);
    if (usage.remaining <= 0) throw new AppError("GENERATION_LIMIT", generationLimitMessage(usage.limit), 429);
    const [row] = await tx
      .insert(artworks)
      .values({
        profileId,
        petId: pet.id,
        characterId: character.id,
        recipeId: recipe.id,
        shareToken: randomToken(18),
        status: "queued",
        clientRequestId: input.requestId ?? null,
      })
      .returning();
    return { art: row!, created: true };
  });

  if (created) {
    await enqueueArtwork(art.id);
    await track("generation_started", profileId, { artwork_id: art.id, character: character.slug, pet_type: pet.species });
  }
  return art;
}

export type CreationView = {
  id: string;
  status: ArtworkView["status"];
  character: { slug: string; name: string };
  generationNumber: number | null;
  previewUrl: string | null;
  thumbUrl: string | null;
  createdAt: string;
};

/** The guest's own creations (oldest first). Failed attempts are left out: they didn't use a generation. */
export async function listCreations(profileId: string): Promise<CreationView[]> {
  const db = await getDb();
  const rows = await db.query.artworks.findMany({
    where: and(eq(artworks.profileId, profileId), ne(artworks.status, "failed")),
    orderBy: [asc(artworks.createdAt), asc(artworks.id)],
    with: { character: { columns: { slug: true, name: true } } },
  });
  const outputIds = rows.map((r) => r.selectedOutputId).filter((v): v is string => !!v);
  const outputs = outputIds.length
    ? await db.query.generationOutputs.findMany({ where: inArray(generationOutputs.id, outputIds), columns: { id: true, previewKey: true, thumbKey: true } })
    : [];
  const byId = new Map(outputs.map((o) => [o.id, o]));
  const storage = getStorage();
  return Promise.all(
    rows.map(async (r) => {
      const out = r.status === "ready" && r.selectedOutputId ? byId.get(r.selectedOutputId) : undefined;
      return {
        id: r.id,
        status: r.status,
        character: r.character,
        generationNumber: r.generationNumber,
        previewUrl: out?.previewKey ? await storage.signedUrl(out.previewKey, 60 * 60) : null,
        thumbUrl: out?.thumbKey ? await storage.signedUrl(out.thumbKey, 60 * 60) : null,
        createdAt: r.createdAt.toISOString(),
      };
    }),
  );
}

/** Owner (session cookie) or anyone holding the share token may view an artwork. */
export function canView(art: { profileId: string; shareToken: string }, viewer: { profileId?: string | null; token?: string | null }) {
  if (viewer.profileId && viewer.profileId === art.profileId) return true;
  if (viewer.token && safeEqual(viewer.token, art.shareToken)) return true;
  return false;
}

export type ArtworkView = {
  id: string;
  status: (typeof artworks.$inferSelect)["status"];
  character: { slug: string; name: string };
  /** The character's sample portrait, shown in the "painting" animation. */
  characterImage: string | null;
  petName: string | null;
  /** The uploaded pet photo, only for the owner and only while the portrait is being painted. */
  petPhotoUrl: string | null;
  previewUrl: string | null;
  shareToken: string | null;
  hasEmail: boolean;
  createdAt: string;
};

export async function getArtworkView(artworkId: string, viewer: { profileId?: string | null; token?: string | null }): Promise<ArtworkView | null> {
  const db = await getDb();
  const art = await db.query.artworks.findFirst({ where: eq(artworks.id, artworkId), with: { character: true, pet: true } });
  if (!art || !canView(art, viewer)) return null;

  let previewUrl: string | null = null;
  if (art.status === "ready" && art.selectedOutputId) {
    const out = await db.query.generationOutputs.findFirst({ where: eq(generationOutputs.id, art.selectedOutputId) });
    if (out?.previewKey) previewUrl = await getStorage().signedUrl(out.previewKey, 60 * 60);
  }
  const isOwner = viewer.profileId === art.profileId;
  const petPhotoUrl = isOwner && isInProgress(art.status) && art.pet.imageKey ? await getStorage().signedUrl(art.pet.imageKey, 60 * 60) : null;
  return {
    id: art.id,
    status: art.status,
    character: { slug: art.character.slug, name: art.character.name },
    characterImage: art.character.cardImage ?? characterSamples[art.character.slug] ?? null,
    petName: art.pet.name,
    petPhotoUrl,
    previewUrl,
    // Only the owner gets the share token (for "send to myself" links).
    shareToken: isOwner ? art.shareToken : null,
    hasEmail: !!art.notifyEmail,
    createdAt: art.createdAt.toISOString(),
  };
}

export function isInProgress(status: string) {
  return (IN_PROGRESS as string[]).includes(status);
}

export async function setNotifyEmail(artworkId: string, profileId: string, email: string) {
  const db = await getDb();
  const [art] = await db
    .update(artworks)
    .set({ notifyEmail: email })
    .where(and(eq(artworks.id, artworkId), eq(artworks.profileId, profileId)))
    .returning({ id: artworks.id, status: artworks.status });
  if (!art) throw new AppError("NOT_FOUND", "Artwork not found.", 404);
  await db.update(profiles).set({ email }).where(eq(profiles.id, profileId));
  return art;
}
