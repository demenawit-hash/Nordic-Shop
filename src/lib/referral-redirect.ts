import { NextResponse, type NextRequest } from "next/server";

/**
 * Affiliate links (?ref=<code> on any page): send the visit through
 * /api/ref, which records it server-side and comes back without ?ref.
 * Edge-safe (no database or Node APIs): validation happens in the route.
 */
export function referralRedirect(req: NextRequest): NextResponse | null {
  const ref = req.nextUrl.searchParams.get("ref");
  if (ref === null) return null;
  const clean = req.nextUrl.clone();
  clean.searchParams.delete("ref");
  const target = new URL("/api/ref", req.url);
  target.searchParams.set("code", ref.slice(0, 64));
  target.searchParams.set("next", `${clean.pathname}${clean.search}`);
  return NextResponse.redirect(target, 307);
}
