import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { getEnv } from "@/lib/env";
import { hmac, safeEqual } from "@/server/security/signing";
import type { StorageProvider, UploadTarget } from "./types";

/**
 * Filesystem storage for local development and tests. Signed URLs point at
 * /api/files and /api/uploads/local which verify an HMAC + expiry.
 */
export class LocalStorageProvider implements StorageProvider {
  readonly name = "local";
  private root: string;

  constructor(root = getEnv().LOCAL_STORAGE_DIR) {
    this.root = path.resolve(root);
  }

  private file(key: string) {
    const resolved = path.resolve(this.root, key);
    if (!resolved.startsWith(this.root + path.sep)) throw new Error("Invalid storage key");
    return resolved;
  }

  static sign(op: "get" | "put", key: string, exp: number, extra = "") {
    return hmac(`${op}:${key}:${exp}:${extra}`);
  }

  static verify(op: "get" | "put", key: string, exp: number, sig: string, extra = "") {
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
    return safeEqual(sig, LocalStorageProvider.sign(op, key, exp, extra));
  }

  async createUploadTarget(key: string, contentType: string): Promise<UploadTarget> {
    const exp = Math.floor(Date.now() / 1000) + 600;
    const sig = LocalStorageProvider.sign("put", key, exp);
    const url = `/api/uploads/local?key=${encodeURIComponent(key)}&exp=${exp}&sig=${sig}`;
    return { url, method: "PUT", headers: { "content-type": contentType } };
  }

  async put(key: string, body: Buffer) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, body);
  }

  async get(key: string) {
    return readFile(this.file(key));
  }

  async exists(key: string) {
    try {
      await stat(this.file(key));
      return true;
    } catch {
      return false;
    }
  }

  async signedUrl(key: string, expiresInSeconds: number, opts?: { downloadName?: string }) {
    const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const dl = opts?.downloadName ?? "";
    const sig = LocalStorageProvider.sign("get", key, exp, dl);
    const q = new URLSearchParams({ key, exp: String(exp), sig });
    if (dl) q.set("dl", dl);
    return `${getEnv().APP_URL}/api/files?${q.toString()}`;
  }

  async delete(keys: string[]) {
    await Promise.all(keys.map((k) => rm(this.file(k), { force: true })));
  }
}
