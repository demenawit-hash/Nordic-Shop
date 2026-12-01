import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/logger";
import { REF_COOKIE, attributionMaxAgeSeconds, recordReferralVisit } from "@/server/affiliates/service";

export const dynamic = "force-dynamic";

/** Link previews and crawlers shouldn't count as clicks. */
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|embedly|headless/i;

/** Only same-site paths: never redirect to another host. */
function safeNext(raw: string | null) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
  return raw;
}

/**
 * Affiliate link landing (/?ref=<code> is routed here by the middleware):
 * validates the code, records the click, stores the signed referral cookie
 * and sends the visitor on to the page without ?ref. Never fails the visit.
 */
export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  // Same host the visitor came in on, so the cookie and the page match.
  const res = NextResponse.redirect(new URL(next, req.url), 303);
  res.headers.set("cache-control", "no-store");
  res.headers.set("x-robots-tag", "noindex");
  if (BOT_RE.test(req.headers.get("user-agent") ?? "")) return res;
  try {
    const token = await recordReferralVisit(req.nextUrl.searchParams.get("code"), {
      existingCookie: req.cookies.get(REF_COOKIE)?.value,
      landingPath: next,
    });
    if (token) {
      res.cookies.set(REF_COOKIE, token, {
        httpOnly: true,
        secure: getEnv().APP_URL.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        maxAge: attributionMaxAgeSeconds(),
      });
    }
  } catch (err) {
    log.error("affiliate_visit_failed", { err });
  }
  return res;
}
