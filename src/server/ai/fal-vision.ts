import sharp from "sharp";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { ProviderError } from "@/lib/errors";
import { decideEvaluation, EvalSchema, evalPrompt, extractJson } from "./anthropic";
import { providerFetch } from "./http";
import type { EvaluationInput, QualityEvaluator } from "./types";

const VISION = "https://fal.run/fal-ai/any-llm/vision";

async function askVision(model: string, prompt: string, image: Buffer): Promise<unknown> {
  const res = await providerFetch("fal", VISION, {
    method: "POST",
    timeoutMs: 60_000,
    headers: { Authorization: `Key ${getEnv().FAL_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt, image_url: `data:image/jpeg;base64,${image.toString("base64")}` }),
  });
  const json = (await res.json()) as { output?: string; error?: string | null };
  if (!json.output) throw new ProviderError("fal", `vision returned no output${json.error ? `: ${json.error}` : ""}`, true);
  return extractJson(json.output);
}

/** The endpoint takes one image, so the customer's photo and the candidate are placed side by side. */
async function sideBySide(left: Buffer, right: Buffer, height = 768): Promise<Buffer> {
  const a = await sharp(left).rotate().resize({ height }).jpeg().toBuffer({ resolveWithObject: true });
  const b = await sharp(right).resize({ height }).jpeg().toBuffer({ resolveWithObject: true });
  const gap = 24;
  return sharp({ create: { width: a.info.width + gap + b.info.width, height, channels: 3, background: "#ffffff" } })
    .composite([
      { input: a.data, left: 0, top: 0 },
      { input: b.data, left: a.info.width + gap, top: 0 },
    ])
    .jpeg({ quality: 85 })
    .toBuffer();
}

const AnatomySchema = z.object({ human_anatomy: z.boolean(), where: z.string().optional() });

export function anatomyPrompt(species: string) {
  return `Inspect this AI-generated portrait of a ${species} wearing a costume. Real ${species} paws (furry toes, pads, claws) are fine, even if they rest on a cushion or are crossed.
FAIL it if the animal has ANY human anatomy: hands with separate human-like fingers or thumbs (even if furry or dark), human forearms/elbows/wrists coming out of sleeves, hands clasped or resting in a lap, a human torso, waist or lap, or a seated/standing human posture.
The image may be only the lower part of the portrait; look at every sleeve, cuff and edge. Answer ONLY JSON: {"human_anatomy": true|false, "where": "<short>"}`;
}

/** The lower part of the portrait, enlarged: hands and sleeves sit there and are small in the full view. */
async function lowerPart(candidate: Buffer): Promise<Buffer> {
  const img = sharp(candidate);
  const { width = 1024, height = 1024 } = await img.metadata();
  const top = Math.round(height * 0.4);
  return img
    .extract({ left: 0, top, width, height: height - top })
    .resize({ width: 1024, height: 1024, fit: "inside" })
    .jpeg({ quality: 85 })
    .toBuffer();
}

/** An unreadable answer counts as human anatomy: the check fails closed, never open. */
async function anatomyCheck(model: string, species: string, image: Buffer, region: string): Promise<string | null> {
  try {
    const parsed = AnatomySchema.safeParse(await askVision(model, anatomyPrompt(species), image));
    if (!parsed.success) return `${region}: unreadable anatomy answer`;
    return parsed.data.human_anatomy ? `${region}: ${parsed.data.where ?? "human anatomy"}` : null;
  } catch (e) {
    return `${region}: anatomy check failed (${e instanceof Error ? e.message : "error"})`;
  }
}

/**
 * Quality gate on fal's vision LLM endpoint. Three checks run in parallel:
 * the full evaluation (identity, character, defects) and a dedicated
 * human-anatomy check on the whole portrait and on its enlarged lower part,
 * because a single broad prompt misses hands. Human anatomy flagged by any
 * of them, or an anatomy check that can't be read, blocks the portrait, so
 * it is regenerated (or held for admin review) instead of reaching the customer.
 */
export class FalVisionQualityEvaluator implements QualityEvaluator {
  readonly name = "fal-vision";

  async evaluate(input: EvaluationInput) {
    const env = getEnv();
    const species = input.species === "cat" || input.species === "dog" ? input.species : "pet";
    const portrait = await sharp(input.candidate).resize({ width: 1024, height: 1024, fit: "inside" }).jpeg({ quality: 85 }).toBuffer();
    const [full, ...anatomy] = await Promise.all([
      askVision(env.FAL_EVAL_MODEL, evalPrompt(input.characterName, species, "side-by-side"), await sideBySide(input.source, input.candidate)),
      anatomyCheck(env.FAL_ANATOMY_MODEL, species, portrait, "whole"),
      anatomyCheck(env.FAL_ANATOMY_MODEL, species, await lowerPart(input.candidate), "lower"),
    ]);
    const parsed = EvalSchema.safeParse(full);
    if (!parsed.success) throw new ProviderError("fal", `evaluation schema mismatch: ${parsed.error.message}`, true);
    const result = parsed.data;
    const findings = anatomy.filter((f): f is string => f !== null);
    if (findings.length) result.defects.human_anatomy = true;
    const evaluation = decideEvaluation(result, `fal:${env.FAL_EVAL_MODEL}+${env.FAL_ANATOMY_MODEL}`);
    return { ...evaluation, issues: [...evaluation.issues, ...findings.map((f) => `anatomy(${f})`)], costCents: env.EVALUATION_COST_CENTS * 3 };
  }
}
