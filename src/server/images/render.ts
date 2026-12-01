import { createHash } from "node:crypto";
import sharp, { type Sharp } from "sharp";
import type { PrintSpec } from "@/server/db/schema";

const MM_PER_INCH = 25.4;

export function printPixelSize(spec: PrintSpec) {
  return {
    width: Math.round((spec.widthMm / MM_PER_INCH) * spec.dpi),
    height: Math.round((spec.heightMm / MM_PER_INCH) * spec.dpi),
    margin: Math.round((spec.marginMm / MM_PER_INCH) * spec.dpi),
  };
}

/** DPI the artwork effectively prints at inside the bordered area of `spec`. */
export function effectiveDpi(srcWidth: number, srcHeight: number, spec: PrintSpec) {
  const innerWIn = (spec.widthMm - 2 * spec.marginMm) / MM_PER_INCH;
  const innerHIn = (spec.heightMm - 2 * spec.marginMm) / MM_PER_INCH;
  // cover-fit: the limiting dimension is the one with the smaller scale headroom
  const scale = Math.max(innerWIn / srcWidth, innerHIn / srcHeight);
  return Math.floor(1 / scale);
}

/**
 * Horizontal center of the pet (0..1), or null when it can't be told apart from the background.
 * Studio backdrops are near-uniform: the backdrop color is the median of the top edge, and the
 * pet is whatever differs from it in the head band (rows 10–65%; the coat at the bottom often
 * spans the full width). Painted, busy backgrounds return null.
 */
export async function subjectCenterX(img: Buffer): Promise<number | null> {
  const W = 96;
  const { data, info } = await sharp(img).toColorspace("srgb").removeAlpha().resize({ width: W }).raw().toBuffer({ resolveWithObject: true });
  const H = info.height;
  const px = (x: number, y: number) => {
    const i = (y * W + x) * 3;
    return [data.readUInt8(i), data.readUInt8(i + 1), data.readUInt8(i + 2)] as const;
  };
  const edge: (readonly [number, number, number])[] = [];
  for (let y = 0; y < Math.max(2, Math.round(H * 0.06)); y++) for (let x = 0; x < W; x++) edge.push(px(x, y));
  const median = (k: 0 | 1 | 2) => edge.map((c) => c[k]).sort((a, b) => a - b)[edge.length >> 1] ?? 0;
  const bg = [median(0), median(1), median(2)] as const;
  const dist = (c: readonly [number, number, number]) => Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]);
  const THRESHOLD = 48;
  if (edge.filter((c) => dist(c) < THRESHOLD).length / edge.length < 0.85) return null;

  const cols = new Uint32Array(W);
  let total = 0;
  for (let y = Math.round(H * 0.1); y < Math.round(H * 0.65); y++) {
    for (let x = 0; x < W; x++) {
      if (dist(px(x, y)) >= THRESHOLD) {
        cols[x] = (cols[x] ?? 0) + 1;
        total++;
      }
    }
  }
  const band = Math.round(H * 0.55) * W;
  if (total < band * 0.08 || total > band * 0.9) return null;
  // midpoint of the 5th–95th percentile of the pet's columns: its visual extent, robust to stray pixels
  const at = (q: number) => {
    let acc = 0;
    for (let x = 0; x < W; x++) if ((acc += cols[x] ?? 0) >= total * q) return x;
    return W - 1;
  };
  return (at(0.05) + at(0.95) + 1) / 2 / W;
}

/**
 * Cover-fits the artwork to width×height, centering the crop on the pet rather than on sharp's
 * "attention" region (which follows shiny props such as sunglasses or a chain and pushes the pet
 * off-center). Falls back to a plain center crop.
 */
export async function fitArt(art: Buffer, width: number, height: number): Promise<Sharp> {
  const meta = await sharp(art).metadata();
  const srcW = meta.width ?? 0;
  const srcH = meta.height ?? 0;
  const cropW = Math.round(srcH * (width / height));
  if (srcW > cropW + 1) {
    const cx = (await subjectCenterX(art)) ?? 0.5;
    const left = Math.min(srcW - cropW, Math.max(0, Math.round(cx * srcW - cropW / 2)));
    return sharp(art).extract({ left, top: 0, width: cropW, height: srcH }).toColorspace("srgb").resize({ width, height, fit: "fill", kernel: "lanczos3" });
  }
  return sharp(art).toColorspace("srgb").resize({ width, height, fit: "cover", position: "centre", kernel: "lanczos3" });
}

export type RenderedPrint = { buffer: Buffer; width: number; height: number; dpi: number; effectiveDpi: number; sha256: string };

/**
 * Deterministic product renderer: places the master artwork on the paper
 * with a cream border (no AI involved). Output is an sRGB JPEG at the
 * spec's DPI, ready to send to a printer.
 */
export async function renderPrint(master: Buffer, spec: PrintSpec, minDpi: number): Promise<RenderedPrint> {
  const meta = await sharp(master).metadata();
  if (!meta.width || !meta.height) throw new Error("Master artwork has no dimensions");
  const eff = effectiveDpi(meta.width, meta.height, spec);
  if (eff < minDpi) throw new Error(`Print resolution too low: ${eff} DPI < ${minDpi} DPI`);

  const { width, height, margin } = printPixelSize(spec);
  const innerW = width - 2 * margin;
  const innerH = height - 2 * margin;

  const art = await (await fitArt(master, innerW, innerH)).toBuffer();

  const buffer = await sharp({ create: { width, height, channels: 3, background: spec.background } })
    .composite([{ input: art, left: margin, top: margin }])
    .withMetadata({ density: spec.dpi })
    .jpeg({ quality: 95, chromaSubsampling: "4:4:4", mozjpeg: true })
    .toBuffer();

  return { buffer, width, height, dpi: spec.dpi, effectiveDpi: eff, sha256: sha256(buffer) };
}

/**
 * Web preview laid out like the print (same cream border and crop as renderPrint), drawn straight
 * from the generated image so it's ready before the print master is upscaled. No watermark: it's a
 * clean 1080px image, far below print resolution.
 */
export async function renderPreview(art: Buffer, spec: PrintSpec, maxWidth = 1080): Promise<Buffer> {
  const full = printPixelSize(spec);
  const scale = maxWidth / full.width;
  const width = maxWidth;
  const height = Math.round(full.height * scale);
  const margin = Math.round(full.margin * scale);
  const inner = await (await fitArt(art, width - 2 * margin, height - 2 * margin)).toBuffer();
  return sharp({ create: { width, height, channels: 3, background: spec.background } })
    .composite([{ input: inner, left: margin, top: margin }])
    .webp({ quality: 84 })
    .toBuffer();
}

export async function renderThumb(master: Buffer, width = 360): Promise<Buffer> {
  return sharp(master).resize({ width }).webp({ quality: 78 }).toBuffer();
}

export function sha256(buf: Buffer) {
  return createHash("sha256").update(buf).digest("hex");
}
