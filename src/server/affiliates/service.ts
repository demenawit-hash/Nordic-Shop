import { randomInt } from "node:crypto";
import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { getDb, type DbOrTx } from "@/server/db/client";
import { affiliateClicks, affiliateCommissions, affiliatePartners, affiliatePayouts, orders, type CommissionStatus } from "@/server/db/schema";
import { signValue, verifySignedValue } from "@/server/security/signing";

/* -------------------------------------------------------------------------- */
/* Codes                                                                      */
/* -------------------------------------------------------------------------- */

/** The ?ref= value: lowercase letters, digits and dashes. */
const CODE_RE = /^[a-z0-9][a-z0-9-]{2,47}$/;
/** Unambiguous lowercase letters and digits for the random suffix. */
const SUFFIX_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function normalizeRefCode(raw: string | null | undefined): string | null {
  const code = (raw ?? "").trim().toLowerCase();
  return CODE_RE.test(code) ? code : null;
}

/** "Ruff Ruff Trimmaamo" → "ruffruff-trimmaamo" (Finnish letters folded to ASCII). */
export function slugify(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/g, "");
}

/** A readable prefix plus a random suffix ("ruffruff-k7q2m"), so a code can't be guessed from the business name. */
export function generateRefCode(prefix: string) {
  const base = slugify(prefix) || "partner";
  let suffix = "";
  for (let i = 0; i < 5; i++) suffix += SUFFIX_ALPHABET[randomInt(SUFFIX_ALPHABET.length)];
  return `${base}-${suffix}`;
}

export function affiliateLink(code: string) {
  return `${getEnv().APP_URL}/?ref=${code}`;
}

/* -------------------------------------------------------------------------- */
/* Partners (admin)                                                           */
/* -------------------------------------------------------------------------- */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const PartnerFields = {
  businessName: z.string().trim().min(2, "Enter the business name").max(120),
  contactName: optionalText(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .nullish()
    .transform((v) => v || null)
    .pipe(z.string().email("Enter a valid email").nullable()),
  phone: optionalText(40),
  location: optionalText(120),
  /** Percent with up to two decimals (20, 12.5). Stored as basis points. */
  commissionPercent: z.number().min(0).max(100, "At most 100%").multipleOf(0.01, "Use at most two decimals"),
  notes: optionalText(1000),
};

export const CreatePartnerSchema = z
  .object({
    ...PartnerFields,
    /** Optional readable start of the code; defaults to the business name. */
    codePrefix: optionalText(24),
  })
  .strict();
export const UpdatePartnerSchema = z.object(PartnerFields).strict();
export type CreatePartnerInput = z.infer<typeof CreatePartnerSchema>;

const toBps = (percent: number) => Math.round(percent * 100);

export async function createPartner(input: CreatePartnerInput) {
  const db = await getDb();
  const { codePrefix, commissionPercent, ...fields } = input;
  // A collision on the random suffix is very unlikely; retry a few times anyway.
  for (let attempt = 0; attempt < 5; attempt++) {
    const [row] = await db
      .insert(affiliatePartners)
      .values({ ...fields, code: generateRefCode(codePrefix ?? fields.businessName), commissionBps: toBps(commissionPercent) })
      .onConflictDoNothing({ target: affiliatePartners.code })
      .returning();
    if (row) return row;
  }
  throw new AppError("CODE_CONFLICT", "Couldn't create a unique link. Please try again.", 409);
}

/** Changing the rate only affects orders placed from now on; existing commissions keep their snapshot. */
export async function updatePartner(id: string, input: z.infer<typeof UpdatePartnerSchema>) {
  const db = await getDb();
  const { commissionPercent, ...fields } = input;
  const [row] = await db
    .update(affiliatePartners)
    .set({ ...fields, commissionBps: toBps(commissionPercent) })
    .where(eq(affiliatePartners.id, id))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Partner not found", 404);
  return row;
}

export async function setPartnerActive(id: string, active: boolean) {
  const db = await getDb();
  const [row] = await db.update(affiliatePartners).set({ active }).where(eq(affiliatePartners.id, id)).returning();
  if (!row) throw new AppError("NOT_FOUND", "Partner not found", 404);
}

/* -------------------------------------------------------------------------- */
/* Referral visits and attribution                                            */
/* -------------------------------------------------------------------------- */

/** Signed, httpOnly cookie holding the latest valid referral. */
export const REF_COOKIE = "pp_ref";
/** Repeat visits through the same link within this window count as one click. */
const CLICK_DEDUPE_MS = 24 * 3600_000;

type ReferralCookie = { partnerId: string; clickId: string; at: number };

export function parseReferralCookie(token: string | null | undefined): ReferralCookie | null {
  const value = verifySignedValue(token);
  if (!value) return null;
  const [version, partnerId, clickId, at] = value.split("|");
  if (version !== "v1" || !partnerId || !clickId || !at || !/^\d+$/.test(at)) return null;
  return { partnerId, clickId, at: Number(at) };
}

export function attributionMaxAgeSeconds() {
  return getEnv().AFFILIATE_ATTRIBUTION_DAYS * 24 * 3600;
}

/**
 * A visit through ?ref=<code>. Unknown or inactive codes are ignored (and an
 * existing referral is kept). A valid one records a click and replaces any
 * earlier referral: the most recent link gets the credit (last click).
 * Returns the new cookie value, or null if nothing should change.
 */
export async function recordReferralVisit(rawCode: string | null, opts: { existingCookie?: string | null; landingPath?: string | null; now?: Date } = {}): Promise<string | null> {
  const code = normalizeRefCode(rawCode);
  if (!code) return null;
  const db = await getDb();
  const partner = await db.query.affiliatePartners.findFirst({ where: and(eq(affiliatePartners.code, code), eq(affiliatePartners.active, true)), columns: { id: true } });
  if (!partner) return null;
  const now = opts.now ?? new Date();
  const prev = parseReferralCookie(opts.existingCookie);
  let clickId: string;
  if (prev && prev.partnerId === partner.id && now.getTime() - prev.at < CLICK_DEDUPE_MS) {
    clickId = prev.clickId;
  } else {
    const [click] = await db
      .insert(affiliateClicks)
      .values({ partnerId: partner.id, landingPath: opts.landingPath?.slice(0, 200) ?? null, createdAt: now })
      .returning({ id: affiliateClicks.id });
    clickId = click!.id;
  }
  return signValue(`v1|${partner.id}|${clickId}|${now.getTime()}`);
}

export type Referral = { partnerId: string; clickId: string; commissionBps: number };

/**
 * The partner to credit for an order, from the signed referral cookie only:
 * the signature must be valid, the visit within the attribution window, and
 * the partner still active. Nothing from the order form is trusted.
 */
export async function resolveReferral(token: string | null | undefined, db?: DbOrTx, now = new Date()): Promise<Referral | null> {
  const ref = parseReferralCookie(token);
  if (!ref) return null;
  if (ref.at > now.getTime() + 60_000 || now.getTime() - ref.at > attributionMaxAgeSeconds() * 1000) return null;
  const conn = db ?? (await getDb());
  const partner = await conn.query.affiliatePartners.findFirst({ where: and(eq(affiliatePartners.id, ref.partnerId), eq(affiliatePartners.active, true)) });
  if (!partner) return null;
  const click = await conn.query.affiliateClicks.findFirst({ where: and(eq(affiliateClicks.id, ref.clickId), eq(affiliateClicks.partnerId, partner.id)), columns: { id: true } });
  if (!click) return null;
  return { partnerId: partner.id, clickId: click.id, commissionBps: partner.commissionBps };
}

/* -------------------------------------------------------------------------- */
/* Commissions                                                                */
/* -------------------------------------------------------------------------- */

/** Commission is paid on the print revenue: what the customer paid, without delivery. */
export function computeCommission(order: { totalCents: number; deliveryFeeCents: number }, bps: number) {
  const baseCents = Math.max(0, order.totalCents - order.deliveryFeeCents);
  return { baseCents, commissionCents: Math.round((baseCents * bps) / 10_000) };
}

/**
 * Creates the commission for a just-paid order, inside the payment
 * transaction. Idempotent: one commission per order (unique order_id).
 */
export async function recordCommissionForPaidOrder(tx: DbOrTx, order: typeof orders.$inferSelect) {
  if (!order.affiliatePartnerId || order.affiliateCommissionBps == null) return;
  const partner = await tx.query.affiliatePartners.findFirst({ where: eq(affiliatePartners.id, order.affiliatePartnerId), columns: { businessName: true } });
  if (!partner) return;
  const { baseCents, commissionCents } = computeCommission(order, order.affiliateCommissionBps);
  await tx
    .insert(affiliateCommissions)
    .values({
      orderId: order.id,
      partnerId: order.affiliatePartnerId,
      partnerName: partner.businessName,
      orderNumber: order.orderNumber,
      orderTotalCents: order.totalCents,
      baseCents,
      commissionBps: order.affiliateCommissionBps,
      commissionCents,
      currency: order.currency,
      orderDate: order.paidAt ?? order.createdAt,
    })
    .onConflictDoNothing({ target: affiliateCommissions.orderId });
}

/** Refunded or cancelled after payment: the commission no longer counts. Runs inside the order's transaction. */
export async function reverseCommissionForOrder(tx: DbOrTx, orderId: string, reason: string, now = new Date()) {
  const c = await tx.query.affiliateCommissions.findFirst({ where: eq(affiliateCommissions.orderId, orderId) });
  if (!c || c.status === "reversed") return;
  const note = c.status === "paid" && c.paidAt ? `${reason} (already paid to the partner on ${c.paidAt.toISOString().slice(0, 10)}: deduct it from a later payout)` : reason;
  await tx.update(affiliateCommissions).set({ status: "reversed", reversedAt: now, reversalReason: note }).where(eq(affiliateCommissions.id, c.id));
}

const ADMIN_COMMISSION_ACTIONS = {
  approve: { from: ["pending"] as CommissionStatus[], to: "approved" as const },
  unapprove: { from: ["approved"] as CommissionStatus[], to: "pending" as const },
  reverse: { from: ["pending", "approved", "paid"] as CommissionStatus[], to: "reversed" as const },
};
export type CommissionAction = keyof typeof ADMIN_COMMISSION_ACTIONS;
export const CommissionActionSchema = z.object({ action: z.enum(["approve", "unapprove", "reverse"]), reason: optionalText(300) }).strict();

export async function applyCommissionAction(id: string, action: CommissionAction, reason?: string | null) {
  const db = await getDb();
  const def = ADMIN_COMMISSION_ACTIONS[action];
  await db.transaction(async (tx) => {
    const [c] = await tx.select().from(affiliateCommissions).where(eq(affiliateCommissions.id, id)).for("update");
    if (!c) throw new AppError("NOT_FOUND", "Commission not found", 404);
    if (!def.from.includes(c.status)) throw new AppError("INVALID_TRANSITION", `Can't ${action} a commission that is ${c.status}.`, 409);
    if (def.to === "reversed") {
      await reverseCommissionForOrder(tx, c.orderId, reason || "Reversed by admin");
      return;
    }
    await tx
      .update(affiliateCommissions)
      .set({ status: def.to, approvedAt: def.to === "approved" ? new Date() : null })
      .where(eq(affiliateCommissions.id, id));
  });
}

export const PayoutSchema = z
  .object({
    commissionIds: z.array(z.string().uuid()).min(1, "Choose at least one commission").max(500),
    paidAt: z.coerce.date(),
    note: optionalText(500),
  })
  .strict();

/**
 * Records a manual payment to a partner and marks the chosen commissions
 * paid. All of them must belong to the partner and still be unpaid.
 */
export async function recordPayout(partnerId: string, input: z.infer<typeof PayoutSchema>, actor: string) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const ids = [...new Set(input.commissionIds)];
    const rows = await tx
      .select()
      .from(affiliateCommissions)
      .where(and(inArray(affiliateCommissions.id, ids), eq(affiliateCommissions.partnerId, partnerId)))
      .for("update");
    if (rows.length !== ids.length) throw new AppError("NOT_FOUND", "Some commissions weren't found for this partner.", 404);
    const unpaid = rows.filter((r) => r.status === "pending" || r.status === "approved");
    if (unpaid.length !== rows.length) throw new AppError("INVALID_TRANSITION", "Only pending or approved commissions can be paid.", 409);
    const amountCents = rows.reduce((s, r) => s + r.commissionCents, 0);
    const [payout] = await tx.insert(affiliatePayouts).values({ partnerId, amountCents, paidAt: input.paidAt, note: input.note, recordedBy: actor }).returning();
    await tx.update(affiliateCommissions).set({ status: "paid", paidAt: input.paidAt, payoutId: payout!.id }).where(inArray(affiliateCommissions.id, ids));
    return payout!;
  });
}

/* -------------------------------------------------------------------------- */
/* Reporting                                                                  */
/* -------------------------------------------------------------------------- */

export type PartnerStats = {
  clicks: number;
  orders: number;
  revenueCents: number;
  commissionCents: number;
  pendingCents: number;
  paidCents: number;
  /** Reversed after being paid out: to deduct from a later payout. */
  owedBackCents: number;
  conversionRate: number | null;
};

const EMPTY: PartnerStats = { clicks: 0, orders: 0, revenueCents: 0, commissionCents: 0, pendingCents: 0, paidCents: 0, owedBackCents: 0, conversionRate: null };

/** Per-partner totals. Reversed commissions (refunds) don't count as orders, revenue or earnings. */
export async function partnerStats(partnerIds?: string[]): Promise<Map<string, PartnerStats>> {
  const db = await getDb();
  const clickRows = await db
    .select({ partnerId: affiliateClicks.partnerId, n: sql<number>`count(*)::int` })
    .from(affiliateClicks)
    .where(partnerIds ? inArray(affiliateClicks.partnerId, partnerIds) : undefined)
    .groupBy(affiliateClicks.partnerId);
  const live = sql`${affiliateCommissions.status} <> 'reversed'`;
  const commRows = await db
    .select({
      partnerId: affiliateCommissions.partnerId,
      orders: sql<number>`count(*) filter (where ${live})::int`,
      revenue: sql<number>`coalesce(sum(${affiliateCommissions.orderTotalCents}) filter (where ${live}), 0)::int`,
      commission: sql<number>`coalesce(sum(${affiliateCommissions.commissionCents}) filter (where ${live}), 0)::int`,
      pending: sql<number>`coalesce(sum(${affiliateCommissions.commissionCents}) filter (where ${affiliateCommissions.status} in ('pending', 'approved')), 0)::int`,
      paid: sql<number>`coalesce(sum(${affiliateCommissions.commissionCents}) filter (where ${affiliateCommissions.status} = 'paid'), 0)::int`,
      owedBack: sql<number>`coalesce(sum(${affiliateCommissions.commissionCents}) filter (where ${affiliateCommissions.status} = 'reversed' and ${affiliateCommissions.paidAt} is not null), 0)::int`,
    })
    .from(affiliateCommissions)
    .where(partnerIds ? inArray(affiliateCommissions.partnerId, partnerIds) : undefined)
    .groupBy(affiliateCommissions.partnerId);

  const out = new Map<string, PartnerStats>();
  const get = (id: string) => out.get(id) ?? (out.set(id, { ...EMPTY }), out.get(id)!);
  for (const r of clickRows) get(r.partnerId).clicks = Number(r.n);
  for (const r of commRows) {
    Object.assign(get(r.partnerId), {
      orders: Number(r.orders),
      revenueCents: Number(r.revenue),
      commissionCents: Number(r.commission),
      pendingCents: Number(r.pending),
      paidCents: Number(r.paid),
      owedBackCents: Number(r.owedBack),
    });
  }
  for (const s of out.values()) s.conversionRate = s.clicks > 0 ? s.orders / s.clicks : null;
  return out;
}

export function statsFor(map: Map<string, PartnerStats>, id: string): PartnerStats {
  return map.get(id) ?? { ...EMPTY };
}

/** Partners with their totals, most revenue first. */
export async function listPartnersWithStats() {
  const db = await getDb();
  const partners = await db.query.affiliatePartners.findMany({ orderBy: desc(affiliatePartners.createdAt) });
  const stats = await partnerStats();
  return partners
    .map((p) => ({ ...p, stats: statsFor(stats, p.id) }))
    .sort((a, b) => b.stats.revenueCents - a.stats.revenueCents || b.stats.orders - a.stats.orders || b.createdAt.getTime() - a.createdAt.getTime());
}

export async function getPartnerDetail(id: string) {
  const db = await getDb();
  const partner = await db.query.affiliatePartners.findFirst({ where: eq(affiliatePartners.id, id) });
  if (!partner) return null;
  const [stats, commissions, payouts, recentClicks, pendingOrders] = await Promise.all([
    partnerStats([id]),
    db.query.affiliateCommissions.findMany({
      where: eq(affiliateCommissions.partnerId, id),
      orderBy: desc(affiliateCommissions.orderDate),
      with: { order: { columns: { id: true, status: true, paymentStatus: true } } },
      limit: 500,
    }),
    db.query.affiliatePayouts.findMany({ where: eq(affiliatePayouts.partnerId, id), orderBy: desc(affiliatePayouts.paidAt) }),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(affiliateClicks)
      .where(and(eq(affiliateClicks.partnerId, id), gte(affiliateClicks.createdAt, new Date(Date.now() - 30 * 24 * 3600_000)))),
    // Referred orders that haven't been paid (yet): shown for context, never commissioned.
    db.query.orders.findMany({
      where: and(eq(orders.affiliatePartnerId, id), ne(orders.paymentStatus, "paid"), ne(orders.paymentStatus, "refunded")),
      columns: { id: true, orderNumber: true, status: true, paymentStatus: true, totalCents: true, currency: true, createdAt: true },
      orderBy: desc(orders.createdAt),
      limit: 50,
    }),
  ]);
  return { partner, stats: statsFor(stats, id), commissions, payouts, clicksLast30Days: Number(recentClicks[0]?.n ?? 0), unpaidOrders: pendingOrders };
}

/** Commission row for an order (admin order page). */
export async function commissionForOrder(orderId: string) {
  const db = await getDb();
  return db.query.affiliateCommissions.findFirst({ where: eq(affiliateCommissions.orderId, orderId) });
}
