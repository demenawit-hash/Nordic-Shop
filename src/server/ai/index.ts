import { getEnv } from "@/lib/env";
import { ClaudePhotoValidator, ClaudeQualityEvaluator } from "./anthropic";
import { FalImageGenerationProvider, FalUpscaler } from "./fal";
import { FalVisionQualityEvaluator } from "./fal-vision";
import { BasicPhotoValidator, MockImageGenerationProvider, MockQualityEvaluator, MockUpscaler } from "./mock";
import type { ImageGenerationProvider, PhotoValidator, QualityEvaluator, Upscaler } from "./types";

type Providers = { generator: ImageGenerationProvider; upscaler: Upscaler; evaluator: QualityEvaluator; photoValidator: PhotoValidator };

let overrides: Partial<Providers> = {};

export function getAi(): Providers {
  const env = getEnv();
  return {
    generator: overrides.generator ?? (env.IMAGE_PROVIDER === "fal" ? new FalImageGenerationProvider() : new MockImageGenerationProvider()),
    upscaler: overrides.upscaler ?? (env.UPSCALER_PROVIDER === "fal" ? new FalUpscaler() : new MockUpscaler()),
    evaluator: overrides.evaluator ?? evaluatorFor(env.EVALUATOR_PROVIDER),
    photoValidator: overrides.photoValidator ?? (env.PHOTO_VALIDATOR === "anthropic" ? new ClaudePhotoValidator() : new BasicPhotoValidator()),
  };
}

function evaluatorFor(provider: "fal" | "anthropic" | "mock"): QualityEvaluator {
  if (provider === "fal") return new FalVisionQualityEvaluator();
  if (provider === "anthropic") return new ClaudeQualityEvaluator();
  return new MockQualityEvaluator();
}

export function setAiForTesting(o: Partial<Providers>) {
  overrides = o;
}

export * from "./types";
