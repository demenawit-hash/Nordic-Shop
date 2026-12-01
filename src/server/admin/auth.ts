import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminEmails, getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { safeEqual, signValue, verifySignedValue } from "@/server/security/signing";

export const ADMIN_COOKIE = "pp_admin";
const SESSION_HOURS = 12;
const DEV_ADMIN_PASSWORD = "admin-dev-password";

export type AdminSession = { email: string };

/**
 * Admin login. ADMIN_AUTH=supabase verifies credentials with Supabase Auth
 * and requires the email to be in ADMIN_EMAILS. ADMIN_AUTH=password uses a
 * single strong ADMIN_PASSWORD (fine for a one-person V1).
 * Either way we then issue our own signed, httpOnly, 12h session cookie.
 */
export async function verifyAdminCredentials(email: string, password: string): Promise<AdminSession | null> {
  const env = getEnv();
  if (env.ADMIN_AUTH === "supabase") {
    const normalized = email.trim().toLowerCase();
    if (!adminEmails(env).includes(normalized)) return null;
    const supabase = createClient(env.SUPABASE_URL!, env.SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await supabase.auth.signInWithPassword({ email: normalized, password });
    if (error || !data.user?.email || data.user.email.toLowerCase() !== normalized) return null;
    await supabase.auth.signOut().catch(() => undefined);
    return { email: normalized };
  }
  const expected = env.ADMIN_PASSWORD ?? (env.APP_ENV === "production" ? null : DEV_ADMIN_PASSWORD);
  if (!expected || !safeEqual(password, expected)) return null;
  return { email: email.trim().toLowerCase() || "owner" };
}

export async function startAdminSession(session: AdminSession) {
  const exp = Date.now() + SESSION_HOURS * 3600_000;
  const jar = await cookies();
  jar.set(ADMIN_COOKIE, signValue(`admin|${session.email}|${exp}`), {
    httpOnly: true,
    secure: getEnv().APP_URL.startsWith("https://"),
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
}

export async function endAdminSession() {
  (await cookies()).delete(ADMIN_COOKIE);
}

export function parseAdminToken(token: string | undefined): AdminSession | null {
  const value = verifySignedValue(token);
  if (!value) return null;
  const [kind, email, exp] = value.split("|");
  if (kind !== "admin" || !email || !exp || Number(exp) < Date.now()) return null;
  return { email };
}

export async function getAdminSession(): Promise<AdminSession | null> {
  return parseAdminToken((await cookies()).get(ADMIN_COOKIE)?.value);
}

/** API routes: throws 403 if not an admin. */
export async function requireAdmin(): Promise<AdminSession> {
  const s = await getAdminSession();
  if (!s) throw new AppError("FORBIDDEN", "Not authorized", 403);
  return s;
}

/** Server components: redirects to the login page. */
export async function requireAdminPage(): Promise<AdminSession> {
  const s = await getAdminSession();
  if (!s) redirect("/admin/login");
  return s;
}
