import type { Evaluation } from "@/server/db/schema";

export type GenerationInput = {
  /** Normalized source photo (JPEG). */
  sourceImage: Buffer;
  prompt: string;
  model: string;
  aspectRatio: string;
  params: Record<string, unknown>;
  seed: number;
  /** Used only by the mock provider to tint output. */
  accentColor?: string;
};

export type GenerationJob = { jobId: string };

export type GenerationStatus =
  | { status: "queued" | "running" }
  | { status: "completed"; image: { url?: string; data?: Buffer; width?: number; height?: number }; costCents?: number }
  | { status: "failed"; error: string; retryable: boolean };

export interface ImageGenerationProvider {
  readonly name: string;
  generate(input: GenerationInput): Promise<GenerationJob>;
  getStatus(jobId: string): Promise<GenerationStatus>;
  cancel(jobId: string): Promise<void>;
}

export interface Upscaler {
  readonly name: string;
  /** Returns a larger image; implementations must preserve content (no creative re-drawing). */
  upscale(image: Buffer, opts: { targetWidth: number; targetHeight: number }): Promise<{ buffer: Buffer; costCents: number }>;
}

export type EvaluationInput = {
  source: Buffer;
  candidate: Buffer;
  characterName: string;
  species: string;
  attempt: number;
};

export interface QualityEvaluator {
  readonly name: string;
  evaluate(input: EvaluationInput): Promise<Evaluation & { costCents: number }>;
}

export type PhotoCheck = {
  passed: boolean;
  pet_type: "dog" | "cat" | "other" | "unknown";
  quality: "good" | "acceptable" | "poor";
  /** Internal reason code; mapped to customer copy in the UI layer. */
  reason: PhotoRejectReason | null;
  details?: Record<string, unknown>;
};

export type PhotoRejectReason = "no_pet" | "multiple_pets" | "too_small" | "blurry" | "face_not_visible" | "inappropriate" | "unreadable";

export interface PhotoValidator {
  readonly name: string;
  check(image: Buffer, meta: { width: number; height: number }): Promise<PhotoCheck>;
}
