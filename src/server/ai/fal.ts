import { getEnv } from "@/lib/env";
import { ProviderError } from "@/lib/errors";
import { dataUri } from "@/server/images/normalize";
import { downloadImage, providerFetch } from "./http";
import type { GenerationInput, GenerationJob, GenerationStatus, ImageGenerationProvider, Upscaler } from "./types";

const QUEUE = "https://queue.fal.run";
const SYNC = "https://fal.run";
const MULTI_IMAGE_MODELS = /nano-banana|seedream|gemini-25-flash-image/;

/** Seedream takes pixel dimensions instead of an aspect ratio; the long side is 2048. */
function seedreamSize(aspectRatio: string) {
  const [w, h] = aspectRatio.split(":").map(Number);
  if (!w || !h) return { width: 2048, height: 2048 };
  const scale = 2048 / Math.max(w, h);
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

function headers() {
  return { Authorization: `Key ${getEnv().FAL_KEY}`, "Content-Type": "application/json" };
}

/**
 * fal.ai queue API adapter for instruction-based image editing models
 * (default: FLUX.1 Kontext [pro]). The source photo is sent as a data URI so
 * no customer image URL is ever exposed.
 *
 * The job id is fal's `response_url`, because sub-path models (e.g.
 * fal-ai/flux-pro/kontext) are polled on the parent app path.
 */
export class FalImageGenerationProvider implements ImageGenerationProvider {
  readonly name = "fal";

  async generate(input: GenerationInput): Promise<GenerationJob> {
    const image = dataUri(input.sourceImage, "image/jpeg");
    const body = {
      ...input.params,
      prompt: input.prompt,
      // Multi-image edit models (nano-banana, seedream) take a list; Kontext takes one URL.
      ...(MULTI_IMAGE_MODELS.test(input.model) ? { image_urls: [image] } : { image_url: image }),
      ...(input.model.includes("seedream") ? { image_size: seedreamSize(input.aspectRatio) } : { aspect_ratio: input.aspectRatio }),
      seed: input.seed,
      num_images: 1,
    };
    const res = await providerFetch("fal", `${QUEUE}/${input.model}`, { method: "POST", headers: headers(), body: JSON.stringify(body), timeoutMs: 30_000 });
    const json = (await res.json()) as { request_id?: string; response_url?: string };
    if (!json.request_id || !json.response_url) throw new ProviderError("fal", "queue submit returned no request id", true);
    return { jobId: json.response_url };
  }

  async getStatus(jobId: string): Promise<GenerationStatus> {
    const res = await providerFetch("fal", `${jobId}/status`, { headers: headers(), timeoutMs: 20_000 });
    const st = (await res.json()) as { status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED" };
    if (st.status === "IN_QUEUE") return { status: "queued" };
    if (st.status === "IN_PROGRESS") return { status: "running" };

    let result: { images?: { url: string; width?: number; height?: number }[]; has_nsfw_concepts?: boolean[] };
    try {
      const r = await providerFetch("fal", jobId, { headers: headers(), timeoutMs: 30_000 });
      result = await r.json();
    } catch (err) {
      if (err instanceof ProviderError) return { status: "failed", error: err.message, retryable: err.retryable };
      throw err;
    }
    const img = result.images?.[0];
    if (!img?.url) return { status: "failed", error: "no image in result", retryable: true };
    if (result.has_nsfw_concepts?.[0]) return { status: "failed", error: "provider safety filter triggered", retryable: true };
    return { status: "completed", image: { url: img.url, width: img.width, height: img.height }, costCents: getEnv().GENERATION_COST_CENTS };
  }

  async cancel(jobId: string) {
    await providerFetch("fal", `${jobId}/cancel`, { method: "PUT", headers: headers(), timeoutMs: 10_000 }).catch(() => undefined);
  }
}

/**
 * Conservative ESRGAN upscaling (no "creative" re-drawing that could alter
 * the pet's eyes or markings).
 */
export class FalUpscaler implements Upscaler {
  readonly name = "fal-esrgan";

  async upscale(image: Buffer): Promise<{ buffer: Buffer; costCents: number }> {
    const env = getEnv();
    const body = { image_url: dataUri(image, "image/png"), scale: 4, model: "RealESRGAN_x4plus", output_format: "png" };
    const res = await providerFetch("fal", `${SYNC}/${env.FAL_UPSCALE_MODEL}`, { method: "POST", headers: headers(), body: JSON.stringify(body), timeoutMs: 180_000 });
    const json = (await res.json()) as { image?: { url: string } };
    if (!json.image?.url) throw new ProviderError("fal", "upscaler returned no image", true);
    return { buffer: await downloadImage("fal", json.image.url), costCents: env.UPSCALE_COST_CENTS };
  }
}
