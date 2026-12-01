import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getEnv } from "@/lib/env";
import { getDb } from "@/server/db/client";
import { profiles } from "@/server/db/schema";
import { signValue, verifySignedValue } from "@/server/security/signing";

export const CUSTOMER_COOKIE = "pp_sid";
const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * Anonymous customer identity: a signed, httpOnly cookie holding a profile id.
 * No account needed; email is captured only when the customer offers it.
 */
export async function getSessionProfileId(): Promise<string | null> {
  const jar = await cookies();
  return verifySignedValue(jar.get(CUSTOMER_COOKIE)?.value);
}

/** Route handlers only (cookies can't be set from Server Components). */
export async function ensureProfile(utm?: Record<string, string> | null): Promise<string> {
  const db = await getDb();
  const existing = await getSessionProfileId();
  if (existing) {
    const row = await db.query.profiles.findFirst({ where: eq(profiles.id, existing), columns: { id: true } });
    if (row) return row.id;
  }
  const [created] = await db.insert(profiles).values({ firstUtm: utm ?? null }).returning({ id: profiles.id });
  const jar = await cookies();
  jar.set(CUSTOMER_COOKIE, signValue(created!.id), {
    httpOnly: true,
    secure: getEnv().APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: ONE_YEAR,
  });
  return created!.id;
}
