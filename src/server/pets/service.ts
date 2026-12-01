import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { DEFAULT_PHOTO_REJECTION, PHOTO_REJECTION_COPY } from "@/lib/messages";
import { log } from "@/lib/logger";
import { getAi } from "@/server/ai";
import { getDb } from "@/server/db/client";
import { pets } from "@/server/db/schema";
import { normalizeUpload } from "@/server/images/normalize";
import { getStorage, keys } from "@/server/storage";

export const ALLOWED_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", ""] as const;

export const CreateUploadSchema = z.object({
  contentType: z.string().max(100),
  size: z.number().int().positive(),
  name: z.string().trim().max(40).optional(),
});

export async function createUpload(profileId: string, input: z.infer<typeof CreateUploadSchema>) {
  const env = getEnv();
  if (!(ALLOWED_UPLOAD_TYPES as readonly string[]).includes(input.contentType.toLowerCase()))
    throw new AppError("UNSUPPORTED_FORMAT", "Please upload a JPG, PNG, WebP or HEIC photo.");
  if (input.size > env.MAX_UPLOAD_MB * 1024 * 1024) throw new AppError("FILE_TOO_LARGE", `Please upload a photo smaller than ${env.MAX_UPLOAD_MB} MB.`);

  const db = await getDb();
  const [pet] = await db
    .insert(pets)
    .values({ profileId, name: input.name || null, uploadKey: "pending" })
    .returning({ id: pets.id });
  const uploadKey = keys.upload(pet!.id);
  await db.update(pets).set({ uploadKey }).where(eq(pets.id, pet!.id));
  const upload = await getStorage().createUploadTarget(uploadKey, input.contentType || "application/octet-stream");
  return { petId: pet!.id, upload };
}

export type CompleteUploadResult =
  | { passed: true; petId: string; species: string }
  /**
   * `message` is English fallback copy; clients localize from `reason`, or from
   * `code` + `params` when the file itself was rejected (format, resolution).
   */
  | { passed: false; petId: string; message: string; reason: string; code?: string; params?: Record<string, string | number> };

/**
 * Server-side validation of the uploaded file: real type sniffing, decode,
 * EXIF orientation + stripping, size limits, then the photo-suitability gate.
 */
export async function completeUpload(profileId: string, petId: string): Promise<CompleteUploadResult> {
  const env = getEnv();
  const db = await getDb();
  const storage = getStorage();
  const pet = await db.query.pets.findFirst({ where: and(eq(pets.id, petId), eq(pets.profileId, profileId)) });
  if (!pet) throw new AppError("NOT_FOUND", "Photo not found.", 404);
  if (pet.validationStatus === "passed") return { passed: true, petId, species: pet.species };

  if (!(await storage.exists(pet.uploadKey))) throw new AppError("UPLOAD_MISSING", "Your photo didn't finish uploading. Please try again.");
  const raw = await storage.get(pet.uploadKey);
  if (raw.length > env.MAX_UPLOAD_MB * 1024 * 1024) {
    await storage.delete([pet.uploadKey]);
    throw new AppError("FILE_TOO_LARGE", `Please upload a photo smaller than ${env.MAX_UPLOAD_MB} MB.`);
  }

  let normalized;
  try {
    normalized = await normalizeUpload(raw, { minPx: env.MIN_UPLOAD_PX });
  } catch (err) {
    await storage.delete([pet.uploadKey]);
    const reason = err instanceof AppError ? err.code.toLowerCase() : "unreadable";
    const details = err instanceof AppError ? err.details : undefined;
    log.info("photo_rejected", { petId, reason, ...details });
    await db.update(pets).set({ validationStatus: "failed", validation: { reason, ...details } }).where(eq(pets.id, petId));
    if (err instanceof AppError) {
      const params = Object.fromEntries(Object.entries(details ?? {}).filter(([, v]) => typeof v === "string" || typeof v === "number")) as Record<string, string | number>;
      return { passed: false, petId, reason, message: err.userMessage, code: err.code, params };
    }
    throw err;
  }

  const imageKey = keys.petImage(petId);
  await storage.put(imageKey, normalized.buffer, "image/jpeg");
  // The original upload may contain GPS/EXIF data; we only keep the normalized copy.
  await storage.delete([pet.uploadKey]);

  let check;
  try {
    check = await getAi().photoValidator.check(normalized.buffer, normalized);
  } catch (err) {
    // A validator outage must not block sales: fall back to accepting and let the output evaluator catch problems.
    log.error("photo_validator_failed", { petId, err });
    check = { passed: true, pet_type: "unknown" as const, quality: "acceptable" as const, reason: null, details: { validatorError: true } };
  }

  await db
    .update(pets)
    .set({
      imageKey,
      width: normalized.width,
      height: normalized.height,
      species: check.pet_type,
      validationStatus: check.passed ? "passed" : "failed",
      validation: { ...check },
    })
    .where(eq(pets.id, petId));

  if (!check.passed) {
    const reason = check.reason ?? "unknown";
    return { passed: false, petId, reason, message: PHOTO_REJECTION_COPY[reason] ?? DEFAULT_PHOTO_REJECTION };
  }
  return { passed: true, petId, species: check.pet_type };
}

export async function getOwnedPet(profileId: string, petId: string) {
  const db = await getDb();
  return db.query.pets.findFirst({ where: and(eq(pets.id, petId), eq(pets.profileId, profileId)) });
}
