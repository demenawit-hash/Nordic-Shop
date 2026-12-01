import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "@/lib/env";
import type { StorageProvider, UploadTarget } from "./types";

/** Private Supabase Storage bucket accessed with the service role (server only). */
export class SupabaseStorageProvider implements StorageProvider {
  readonly name = "supabase";
  private client: SupabaseClient;
  private bucket: string;

  constructor() {
    const env = getEnv();
    this.client = createClient(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.bucket = env.SUPABASE_STORAGE_BUCKET;
  }

  private get b() {
    return this.client.storage.from(this.bucket);
  }

  async createUploadTarget(key: string, contentType: string): Promise<UploadTarget> {
    const { data, error } = await this.b.createSignedUploadUrl(key, { upsert: true });
    if (error || !data) throw new Error(`createSignedUploadUrl failed: ${error?.message}`);
    return { url: data.signedUrl, method: "PUT", headers: { "content-type": contentType, "x-upsert": "true" } };
  }

  async put(key: string, body: Buffer, contentType: string) {
    const { error } = await this.b.upload(key, body, { contentType, upsert: true });
    if (error) throw new Error(`storage upload failed: ${error.message}`);
  }

  async get(key: string) {
    const { data, error } = await this.b.download(key);
    if (error || !data) throw new Error(`storage download failed: ${error?.message}`);
    return Buffer.from(await data.arrayBuffer());
  }

  async exists(key: string) {
    const { data, error } = await this.b.exists(key);
    if (error) return false;
    return data;
  }

  async signedUrl(key: string, expiresInSeconds: number, opts?: { downloadName?: string }) {
    const { data, error } = await this.b.createSignedUrl(key, expiresInSeconds, opts?.downloadName ? { download: opts.downloadName } : undefined);
    if (error || !data) throw new Error(`createSignedUrl failed: ${error?.message}`);
    return data.signedUrl;
  }

  async delete(keys: string[]) {
    if (!keys.length) return;
    const { error } = await this.b.remove(keys);
    if (error) throw new Error(`storage delete failed: ${error.message}`);
  }
}
