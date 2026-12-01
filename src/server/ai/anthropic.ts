import { z } from "zod";
import { getEnv } from "@/lib/env";
import { ProviderError } from "@/lib/errors";
import type { Evaluation } from "@/server/db/schema";
import { sharpnessScore, toModelJpeg } from "@/server/images/normalize";
import { providerFetch } from "./http";
import type { EvaluationInput, PhotoCheck, PhotoValidator, QualityEvaluator } from "./types";

type Block = { type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } };

async function callClaude(content: Block[], maxTokens = 600): Promise<string> {
  const env = getEnv();
  const res = await providerFetch("anthropic", "https://api.anthropic.com/v1/messages", {
    method: "POST",
    timeoutMs: 45_000,
    headers: { "x-api-key": env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env.ANTHROPIC_MODEL, max_tokens: maxTokens, temperature: 0, messages: [{ role: "user", content }] }),
  });
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = json.content?.find((c) => c.type === "text")?.text;
  if (!text) throw new ProviderError("anthropic", "empty response", true);
  return text;
}

export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new ProviderError("anthropic", "no JSON in response", true);
  return JSON.parse(text.slice(start, end + 1));
}

async function img(buf: Buffer): Promise<Block> {
  return { type: "image", source: { type: "base64", media_type: "image/jpeg", data: (await toModelJpeg(buf)).toString("base64") } };
}

/* ----------------------------- Photo validation ---------------------------- */

const PhotoSchema = z.object({
  animal_count: z.number().int().min(0),
  pet_type: z.enum(["dog", "cat", "other", "none"]),
  face_visible: z.boolean(),
  pet_large_enough: z.boolean(),
  sharp_enough: z.boolean(),
  inappropriate: z.boolean(),
});

const PHOTO_PROMPT = `You check customer photos for a pet-portrait service. Look at the photo and answer ONLY with JSON:
{"animal_count": <number of animals clearly visible>,
 "pet_type": "dog"|"cat"|"other"|"none" (the main animal),
 "face_visible": <true if the main animal's face/head is clearly visible, roughly facing the camera>,
 "pet_large_enough": <true if the main animal fills a reasonable part of the frame, not a tiny distant subject>,
 "sharp_enough": <true unless the animal is clearly blurry or very dark>,
 "inappropriate": <true if the photo contains nudity, violence, or a child as the main subject>}
People in the background are fine. Be lenient with ordinary phone photos.`;

export class ClaudePhotoValidator implements PhotoValidator {
  readonly name = "claude";

  async check(image: Buffer, meta: { width: number; height: number }): Promise<PhotoCheck> {
    const env = getEnv();
    if (Math.min(meta.width, meta.height) < env.MIN_UPLOAD_PX) return { passed: false, pet_type: "unknown", quality: "poor", reason: "too_small" };
    const sharpness = await sharpnessScore(image);
    const raw = extractJson(await callClaude([await img(image), { type: "text", text: PHOTO_PROMPT }], 300));
    const r = PhotoSchema.parse(raw);
    const pet_type = r.pet_type === "none" ? "unknown" : r.pet_type;
    const details = { ...r, sharpness };
    const fail = (reason: PhotoCheck["reason"]): PhotoCheck => ({ passed: false, pet_type, quality: "poor", reason, details });
    if (r.inappropriate) return fail("inappropriate");
    if (r.pet_type === "none" || r.animal_count === 0) return fail("no_pet");
    if (r.animal_count > 1) return fail("multiple_pets");
    if (!r.pet_large_enough) return fail("too_small");
    if (!r.face_visible) return fail("face_not_visible");
    if (!r.sharp_enough) return fail("blurry");
    return { passed: true, pet_type, quality: sharpness < 8 ? "acceptable" : "good", reason: null, details };
  }
}

/* ----------------------------- Output evaluation ---------------------------- */

export const EvalSchema = z.object({
  same_animal: z.enum(["yes", "unsure", "no"]),
  identity_score: z.number().min(0).max(1),
  character_match: z.boolean(),
  character_score: z.number().min(0).max(1),
  defects: z.object({
    malformed_face: z.boolean(),
    broken_eyes: z.boolean(),
    duplicated_features: z.boolean(),
    extra_or_missing_limbs: z.boolean(),
    severe_distortion: z.boolean(),
    text_or_watermark: z.boolean(),
    multiple_animals: z.boolean(),
    human_present: z.boolean(),
    human_anatomy: z.boolean(),
  }),
  premium_composition: z.boolean(),
  technical_score: z.number().min(0).max(1),
});

/** `layout` says how the two images are given: as two separate images (Claude) or side by side in one image. */
export function evalPrompt(character: string, species: string, layout: "separate" | "side-by-side" = "separate") {
  const intro =
    layout === "separate"
      ? `Image 1 is a customer's photo of their ${species}. Image 2 is an AI-generated "${character}" character portrait`
      : `The LEFT image is a customer's photo of their ${species}. The RIGHT image is an AI-generated "${character}" character portrait`;
  return `${intro} that must show the SAME individual animal.
Judge strictly as a quality inspector who must never let a bad print reach a customer. Answer ONLY with JSON:
{"same_animal": "yes"|"unsure"|"no" (same individual: fur color, markings, ears, eyes, muzzle),
 "identity_score": 0..1,
 "character_match": <is it clearly a ${character} portrait>,
 "character_score": 0..1,
 "defects": {"malformed_face": bool, "broken_eyes": bool, "duplicated_features": bool, "extra_or_missing_limbs": bool,
             "severe_distortion": bool, "text_or_watermark": bool, "multiple_animals": bool, "human_present": bool,
             "human_anatomy": <true if the animal has ANY human body part or humanoid build: hands, fingers, thumbs, human arms,
                               human skin, a human torso or shoulders, human facial features, standing or sitting upright like a person,
                               or paws that hold objects or look like hands. Look closely at the edges and the bottom of the image.
                               Only a real ${species} body with real ${species} paws (or no visible paws) is acceptable>},
 "premium_composition": <centered, well-lit, looks like a premium portrait>,
 "technical_score": 0..1}`;
}

/**
 * Pass/fail is decided from the binary checks (more reliable than raw model
 * scores); the scores are stored for analysis and threshold calibration.
 */
export function decideEvaluation(r: z.infer<typeof EvalSchema>, evaluator: string): Evaluation {
  const issues = Object.entries(r.defects)
    .filter(([, v]) => v)
    .map(([k]) => k);
  if (r.same_animal === "no") issues.push("identity_mismatch");
  if (!r.character_match) issues.push("character_mismatch");
  if (!r.premium_composition) issues.push("weak_composition");
  const blocking = issues.filter((i) => i !== "weak_composition");
  return {
    passed: blocking.length === 0 && r.identity_score >= 0.55,
    identity_score: r.identity_score,
    character_score: r.character_score,
    technical_score: r.technical_score,
    issues,
    evaluator,
  };
}

export class ClaudeQualityEvaluator implements QualityEvaluator {
  readonly name = "claude";

  async evaluate(input: EvaluationInput) {
    const text = await callClaude([await img(input.source), await img(input.candidate), { type: "text", text: evalPrompt(input.characterName, input.species) }]);
    const parsed = EvalSchema.safeParse(extractJson(text));
    if (!parsed.success) throw new ProviderError("anthropic", `evaluation schema mismatch: ${parsed.error.message}`, true);
    return { ...decideEvaluation(parsed.data, `claude:${getEnv().ANTHROPIC_MODEL}`), costCents: getEnv().EVALUATION_COST_CENTS };
  }
}
