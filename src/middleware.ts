import createMiddleware from "next-intl/middleware";
import { NextRequest } from "next/server";
import { referralRedirect } from "./lib/referral-redirect";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

/**
 * Finnish is the default for every visitor: the browser's Accept-Language is
 * ignored, so only an explicit choice from the language switcher (stored in
 * the NEXT_LOCALE cookie) or a /en/... URL shows English.
 */
export default function middleware(req: NextRequest) {
  const referral = referralRedirect(req);
  if (referral) return referral;
  const headers = new Headers(req.headers);
  headers.delete("accept-language");
  return intl(new NextRequest(req, { headers }));
}

export const config = {
  // Customer pages only; API, admin, dev tools, Next internals and static files are left alone.
  matcher: ["/((?!api|admin|dev|_next|_vercel|.*\\..*).*)"],
};
