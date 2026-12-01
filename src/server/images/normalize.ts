import sharp, { type Metadata } from "sharp";
import { AppError } from "@/lib/errors";

export const NORMALIZED_MAX_PX = 2048;

export type SniffedType = "jpeg" | "png" | "webp" | "heic" | null;

/** Detect the real file type from magic bytes; never trust the client MIME type. */
export function sniffImageType(buf: Buffer): SniffedType {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  if (buf.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buf.subarray(8, 12).toString("ascii");
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) return "heic";
  }
  return null;
}

async function heicToJpeg(buf: Buffer): Promise<Buffer> {
  const { default: convert } = await import("heic-convert");
  const out = await convert({ buffer: buf, format: "JPEG", quality: 0.92 });
  return Buffer.from(out);
}

export type NormalizedImage = { buffer: Buffer; width: number; height: number; sourceType: Exclude<SniffedType, null> };

/**
 * Decode any supported upload, apply EXIF orientation, convert to sRGB JPEG,
 * cap the size and drop ALL metadata (GPS, device info, etc.).
 */
export async function normalizeUpload(input: Buffer, opts: { minPx: number }): Promise<NormalizedImage> {
  const type = sniffImageType(input);
  if (!type) throw new AppError("UNSUPPORTED_FORMAT", "Please upload a JPG, PNG, WebP or HEIC photo.");

  let decodable = input;
  if (type === "heic") {
    try {
      decodable = await heicToJpeg(input);
    } catch {
      throw new AppError("UNREADABLE_IMAGE", "We couldn't read this photo. Please try a different one.");
    }
  }

  let meta: Metadata;
  try {
    meta = await sharp(decodable, { failOn: "error" }).metadata();
  } catch {
    throw new AppError("UNREADABLE_IMAGE", "We couldn't read this photo. Please try a different one.");
  }
  if (!meta.width || !meta.height) throw new AppError("UNREADABLE_IMAGE", "We couldn't read this photo. Please try a different one.");

  try {
    // sharp drops metadata unless .withMetadata()/.keepMetadata() is called.
    const { data, info } = await sharp(decodable, { failOn: "error" })
      .rotate()
      .toColorspace("srgb")
      .resize({ width: NORMALIZED_MAX_PX, height: NORMALIZED_MAX_PX, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });

    if (Math.min(info.width, info.height) < opts.minPx) {
      throw new AppError(
        "TOO_SMALL",
        `This photo is too small (${info.width} × ${info.height} pixels). Please upload a photo at least ${opts.minPx} pixels on its shortest side — an original from your camera roll works best, not one saved from a chat app.`,
        400,
        undefined,
        { width: info.width, height: info.height, minPx: opts.minPx, sourceType: type, bytes: input.length },
      );
    }
    return { buffer: data, width: info.width, height: info.height, sourceType: type };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("UNREADABLE_IMAGE", "We couldn't read this photo. Please try a different one.");
  }
}

/**
 * Cheap sharpness estimate: standard deviation of the Laplacian on a
 * downscaled greyscale copy. Very low values mean a blurry photo.
 */
export async function sharpnessScore(jpeg: Buffer): Promise<number> {
  const { data, info } = await sharp(jpeg)
    .greyscale()
    .resize({ width: 512, height: 512, fit: "inside" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * data[i]! - data[i - 1]! - data[i + 1]! - data[i - w]! - data[i + w]!;
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
}

/** Downscaled JPEG used when sending images to vision models (keeps token cost low). */
export async function toModelJpeg(buf: Buffer, maxPx = 768): Promise<Buffer> {
  return sharp(buf).resize({ width: maxPx, height: maxPx, fit: "inside" }).jpeg({ quality: 85 }).toBuffer();
}

export function dataUri(buf: Buffer, mime: string) {
  return `data:${mime};base64,${buf.toString("base64")}`;
}
