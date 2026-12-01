import { createClient } from "@supabase/supabase-js";

/**
 * Creates the private Supabase Storage bucket with size and type limits.
 * The bucket also holds generated print masters, which are larger than customer
 * photos, so its limit is separate from MAX_UPLOAD_MB (enforced by the app).
 */
async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET ?? "artworks";
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const opts = {
    public: false,
    fileSizeLimit: `${process.env.STORAGE_OBJECT_MAX_MB ?? 45}MB`,
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/octet-stream"],
  };
  const { error } = await supabase.storage.createBucket(bucket, opts);
  if (error && !/already exists/i.test(error.message)) throw error;
  if (error) await supabase.storage.updateBucket(bucket, opts);
  console.log(`Bucket "${bucket}" is private and ready (max ${opts.fileSizeLimit} per file)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
