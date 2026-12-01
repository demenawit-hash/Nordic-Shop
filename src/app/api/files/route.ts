import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { route } from "@/server/http";
import { getStorage } from "@/server/storage";
import { LocalStorageProvider } from "@/server/storage/local";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** Serves signed private files when STORAGE_PROVIDER=local (development only). */
export const GET = route("files.get", async (req) => {
  if (getEnv().STORAGE_PROVIDER !== "local") throw new AppError("NOT_FOUND", "Not found", 404);
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? "";
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig") ?? "";
  const dl = url.searchParams.get("dl") ?? "";
  if (!LocalStorageProvider.verify("get", key, exp, sig, dl)) throw new AppError("FORBIDDEN", "Link expired", 403);
  const storage = getStorage();
  if (!(await storage.exists(key))) throw new AppError("NOT_FOUND", "Not found", 404);
  const body = await storage.get(key);
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  const headers: Record<string, string> = { "content-type": TYPES[ext] ?? "application/octet-stream", "cache-control": "private, max-age=300" };
  if (dl) headers["content-disposition"] = `attachment; filename="${dl.replace(/[^\w.-]/g, "_")}"`;
  return new Response(new Uint8Array(body), { headers });
});
