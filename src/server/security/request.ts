import type { NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";

export function clientIp(req: Request | NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

/**
 * CSRF defence for cookie-authenticated state-changing requests: the Origin
 * (or Referer) must match our own origin.
 */
export function assertSameOrigin(req: Request) {
  const env = getEnv();
  if (env.APP_ENV === "test") return;
  const origin = req.headers.get("origin") ?? (req.headers.get("referer") ? new URL(req.headers.get("referer")!).origin : null);
  const allowed = new Set([new URL(env.APP_URL).origin]);
  const host = req.headers.get("host");
  if (host) {
    allowed.add(`https://${host}`);
    if (env.APP_ENV !== "production") allowed.add(`http://${host}`);
  }
  if (!origin || !allowed.has(origin)) throw new AppError("BAD_ORIGIN", "Request blocked.", 403);
}

export async function readJson<T>(req: Request, maxBytes = 16_384): Promise<T> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new AppError("PAYLOAD_TOO_LARGE", "Request too large.", 413);
  const text = await req.text();
  if (text.length > maxBytes) throw new AppError("PAYLOAD_TOO_LARGE", "Request too large.", 413);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AppError("BAD_JSON", "Invalid request.", 400);
  }
}

export async function verifyTurnstile(token: string | undefined, ip: string): Promise<boolean> {
  const secret = getEnv().TURNSTILE_SECRET_KEY;
  if (!secret) return true; // not configured → disabled
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    return false;
  }
}
