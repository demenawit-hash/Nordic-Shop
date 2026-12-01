import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getDb, type DbOrTx } from "@/server/db/client";
import { promoCodes } from "@/server/db/schema";
import { MAX_PERCENT_OFF } from "@/server/orders/pricing";

export const normalizePromoCode = (code: string) => code.trim().toUpperCase();

export const CreatePromoSchema = z
  .object({
    code: z
      .string()
      .transform(normalizePromoCode)
      .pipe(z.string().regex(/^[A-Z0-9_-]{3,32}$/, "Use 3–32 letters, numbers, - or _")),
    percentOff: z.number().int().min(1).max(MAX_PERCENT_OFF, `At most ${MAX_PERCENT_OFF}% off`),
    maxRedemptions: z.number().int().min(1).max(100_000).nullable().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    note: z.string().trim().max(200).nullable().optional(),
  })
  .strict();
export type CreatePromoInput = z.infer<typeof CreatePromoSchema>;

/**
 * The promo code if a customer can use it right now. Unknown, inactive,
 * expired and used-up codes all fail the same way, so the message never
 * reveals which codes exist.
 */
export async function findUsablePromo(rawCode: string, db?: DbOrTx) {
  const code = normalizePromoCode(rawCode);
  const conn = db ?? (await getDb());
  const promo = code ? await conn.query.promoCodes.findFirst({ where: eq(promoCodes.code, code) }) : undefined;
  const usable =
    promo &&
    promo.active &&
    (!promo.expiresAt || promo.expiresAt > new Date()) &&
    (promo.maxRedemptions == null || promo.redemptionCount < promo.maxRedemptions);
  if (!usable) throw new AppError("PROMO_INVALID", "This promo code isn't valid.");
  return promo;
}

/** Counts a paid order against its code. Runs inside the payment transaction. */
export async function redeemPromo(tx: DbOrTx, code: string) {
  await tx
    .update(promoCodes)
    .set({ redemptionCount: sql`${promoCodes.redemptionCount} + 1` })
    .where(eq(promoCodes.code, code));
}

/** Like redeemPromo, but only while the code is under its limit; false if it was used up meanwhile. */
export async function redeemPromoWithinLimit(tx: DbOrTx, code: string) {
  const rows = await tx
    .update(promoCodes)
    .set({ redemptionCount: sql`${promoCodes.redemptionCount} + 1` })
    .where(and(eq(promoCodes.code, code), eq(promoCodes.active, true), or(isNull(promoCodes.maxRedemptions), lt(promoCodes.redemptionCount, promoCodes.maxRedemptions))))
    .returning({ id: promoCodes.id });
  return rows.length > 0;
}

/* ---------------------------------- Admin ---------------------------------- */

export async function listPromoCodes() {
  const db = await getDb();
  return db.query.promoCodes.findMany({ orderBy: desc(promoCodes.createdAt) });
}

export async function createPromoCode(input: CreatePromoInput) {
  const db = await getDb();
  const [row] = await db
    .insert(promoCodes)
    .values({ code: input.code, percentOff: input.percentOff, maxRedemptions: input.maxRedemptions ?? null, expiresAt: input.expiresAt ?? null, note: input.note || null })
    .onConflictDoNothing({ target: promoCodes.code })
    .returning();
  if (!row) throw new AppError("PROMO_EXISTS", `The code ${input.code} already exists.`, 409);
  return row;
}

export async function setPromoActive(id: string, active: boolean) {
  const db = await getDb();
  const [row] = await db.update(promoCodes).set({ active }).where(eq(promoCodes.id, id)).returning();
  if (!row) throw new AppError("NOT_FOUND", "Promo code not found", 404);
}
