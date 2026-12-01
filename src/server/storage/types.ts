export type UploadTarget = { url: string; method: "PUT"; headers: Record<string, string> };

/**
 * Object storage abstraction. Everything is private; the browser only ever
 * receives short-lived signed URLs.
 */
export interface StorageProvider {
  readonly name: string;
  createUploadTarget(key: string, contentType: string): Promise<UploadTarget>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  signedUrl(key: string, expiresInSeconds: number, opts?: { downloadName?: string }): Promise<string>;
  delete(keys: string[]): Promise<void>;
}

/** Predictable object keys. */
export const keys = {
  upload: (petId: string) => `pets/${petId}/upload`,
  petImage: (petId: string) => `pets/${petId}/normalized.jpg`,
  raw: (artworkId: string, attempt: number) => `artworks/${artworkId}/generated/candidate-${attempt}.png`,
  upscaled: (artworkId: string, attempt: number) => `artworks/${artworkId}/upscaled/candidate-${attempt}.jpg`,
  print: (artworkId: string, attempt: number, sku: string) => `artworks/${artworkId}/print/${sku.toLowerCase()}-candidate-${attempt}.jpg`,
  preview: (artworkId: string, attempt: number) => `artworks/${artworkId}/preview/preview-${attempt}.webp`,
  thumb: (artworkId: string, attempt: number) => `artworks/${artworkId}/preview/thumb-${attempt}.webp`,
};
