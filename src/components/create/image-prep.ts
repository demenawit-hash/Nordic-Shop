"use client";

const MAX_EDGE = 2560;

/**
 * Downscale large phone photos in the browser before uploading (much faster
 * on mobile data). Falls back to the original file when the browser can't
 * decode it (e.g. HEIC outside Safari) — the server converts those.
 */
export async function prepareImage(file: File): Promise<{ blob: Blob; type: string; previewUrl: string | null }> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 4 * 1024 * 1024 && /image\/(jpeg|png|webp)/.test(file.type)) {
      bitmap.close();
      return { blob: file, type: file.type, previewUrl: URL.createObjectURL(file) };
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    if (!blob) throw new Error("toBlob failed");
    return { blob, type: "image/jpeg", previewUrl: URL.createObjectURL(blob) };
  } catch {
    const type = file.type || (/\.(heic|heif)$/i.test(file.name) ? "image/heic" : "");
    return { blob: file, type, previewUrl: null };
  }
}
