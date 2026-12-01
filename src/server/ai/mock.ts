import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { getEnv } from "@/lib/env";
import type { Evaluation } from "@/server/db/schema";
import type {
  EvaluationInput,
  GenerationInput,
  GenerationJob,
  GenerationStatus,
  ImageGenerationProvider,
  PhotoCheck,
  PhotoValidator,
  QualityEvaluator,
  Upscaler,
} from "./types";

const jobs = new Map<string, Buffer>();

/**
 * Free local stand-in for the AI provider: produces a painterly, tinted
 * 2:3 version of the uploaded photo so the whole flow can be demoed.
 */
export class MockImageGenerationProvider implements ImageGenerationProvider {
  readonly name = "mock";

  async generate(input: GenerationInput): Promise<GenerationJob> {
    const accent = input.accentColor ?? "#7c5c3b";
    const [w, h] = input.aspectRatio === "1:1" ? [1024, 1024] : [832, 1248];
    const art = await sharp(input.sourceImage)
      .resize({ width: Math.round(w * 0.86), height: Math.round(h * 0.86), fit: "cover", position: "attention" })
      .modulate({ saturation: 1.25, brightness: 1.03 })
      .median(5)
      .toBuffer();
    const vignette = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><radialGradient id="g" cx="50%" cy="45%" r="70%"><stop offset="55%" stop-color="${accent}" stop-opacity="0"/><stop offset="100%" stop-color="#120c08" stop-opacity="0.85"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
    );
    const out = await sharp({ create: { width: w, height: h, channels: 3, background: accent } })
      .composite([
        { input: art, gravity: "center", blend: "over" },
        { input: vignette, blend: "over" },
      ])
      .png()
      .toBuffer();
    const jobId = `mock_${randomUUID()}`;
    jobs.set(jobId, out);
    return { jobId };
  }

  async getStatus(jobId: string): Promise<GenerationStatus> {
    const data = jobs.get(jobId);
    if (!data) return { status: "failed", error: "mock job not found (process restarted)", retryable: true };
    return { status: "completed", image: { data }, costCents: 0 };
  }

  async cancel(jobId: string) {
    jobs.delete(jobId);
  }
}

export class MockUpscaler implements Upscaler {
  readonly name = "mock-lanczos";

  async upscale(image: Buffer, opts: { targetWidth: number; targetHeight: number }) {
    const buffer = await sharp(image)
      .resize({ width: opts.targetWidth, height: opts.targetHeight, fit: "outside", kernel: "lanczos3" })
      .png({ compressionLevel: 3 })
      .toBuffer();
    return { buffer, costCents: 0 };
  }
}

export class MockQualityEvaluator implements QualityEvaluator {
  readonly name = "mock";

  async evaluate(input: EvaluationInput): Promise<Evaluation & { costCents: number }> {
    const mode = getEnv().MOCK_EVAL_MODE;
    const fail = mode === "fail_all" || (mode === "fail_first" && input.attempt === 1);
    return {
      passed: !fail,
      identity_score: fail ? 0.4 : 0.9,
      character_score: 0.92,
      technical_score: 0.9,
      issues: fail ? ["mock: simulated anatomy defect"] : [],
      evaluator: this.name,
      costCents: 0,
    };
  }
}

/** Basic validator used when no vision model is configured: decodability, size, blur. */
export class BasicPhotoValidator implements PhotoValidator {
  readonly name = "basic";

  async check(image: Buffer, meta: { width: number; height: number }): Promise<PhotoCheck> {
    const { sharpnessScore } = await import("@/server/images/normalize");
    const sharpness = await sharpnessScore(image);
    if (Math.min(meta.width, meta.height) < getEnv().MIN_UPLOAD_PX)
      return { passed: false, pet_type: "unknown", quality: "poor", reason: "too_small", details: { sharpness } };
    if (sharpness < 4) return { passed: false, pet_type: "unknown", quality: "poor", reason: "blurry", details: { sharpness } };
    return { passed: true, pet_type: "unknown", quality: sharpness < 8 ? "acceptable" : "good", reason: null, details: { sharpness } };
  }
}
