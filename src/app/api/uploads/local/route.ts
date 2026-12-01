import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { route } from "@/server/http";
import { getStorage } from "@/server/storage";
import { LocalStorageProvider } from "@/server/storage/local";

export const dynamic = "force-dynamic";

/** Receives direct uploads when STORAGE_PROVIDER=local (development only). */
export const PUT = route("uploads.local", async (req) => {
  const env = getEnv();
  if (env.STORAGE_PROVIDER !== "local") throw new AppError("NOT_FOUND", "Not found", 404);
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? "";
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig") ?? "";
  if (!LocalStorageProvider.verify("put", key, exp, sig)) throw new AppError("FORBIDDEN", "Upload link expired. Please try again.", 403);
  const max = env.MAX_UPLOAD_MB * 1024 * 1024;
  if (Number(req.headers.get("content-length") ?? 0) > max) throw new AppError("FILE_TOO_LARGE", `Please upload a photo smaller than ${env.MAX_UPLOAD_MB} MB.`, 413);
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > max) throw new AppError("FILE_TOO_LARGE", `Please upload a photo smaller than ${env.MAX_UPLOAD_MB} MB.`, 413);
  await getStorage().put(key, buf, req.headers.get("content-type") ?? "application/octet-stream");
  return NextResponse.json({ ok: true });
});
