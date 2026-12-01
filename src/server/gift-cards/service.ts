import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { gifting, helsinkiDate } from "@/config/christmas";
import { productName } from "@/i18n/catalog";
import { routing } from "@/i18n/routing";
import { translatorFor } from "@/i18n/translator";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { log } from "@/lib/logger";
import { getDb, type DbOrTx } from "@/server/db/client";
import { giftCards, orderEvents, orders, productVariants, type GiftCardDelivery } from "@/server/db/schema";
import { sendSafely } from "@/server/email";
import { giftCardEmail, giftCardReceiptEmail } from "@/server/email/gift-card";
import { getPayments } from "@/server/payments";
import type { NormalizedPaymentEvent } from "@/server/payments/types";
import { signValue, verifySignedValue } from "@/server/security/signing";
import { giftCardPdf } from "./pdf";

/* ----------------------------------- Codes ---------------------------------- */

/** No 0/O, 1/I/L: easy to read aloud and type from a printed card. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const GROUPS = 3;
const GROUP_LEN = 4;

/** NORD-XXXX-XXXX-XXXX: 12 random characters from 31 ≈ 59 bits, from the OS CSPRNG. */
export function generateGiftCode(): string {
  const groups = Array.from({ length: GROUPS }, () => Array.from({ length: GROUP_LEN }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""));
  return ["NORD", ...groups].join("-");
}

/** Accepts any spacing, dashes and case ("nord 7kq4x9pm h2tr" → "NORD-7KQ4-X9PM-H2TR"); null if it can't be a code. */
export function normalizeGiftCode(raw: string): string | null {
  let s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.startsWith("NORD")) s = s.slice(4);
  if (s.length !== GROUPS * GROUP_LEN || [...s].some((c) => !ALPHABET.includes(c))) return null;
  return ["NORD", ...(s.match(new RegExp(`.{${GROUP_LEN}}`, "g")) ?? [])].join("-");
}

/* --------------------------------- Purchase --------------------------------- */

const name = z.string().trim().min(2).max(100);

export const GiftCardPurchaseSchema = z
  .object({
    variantSku: z.string().min(1).max(40),
    buyerName: name,
    buyerEmail: z.string().trim().toLowerCase().email().max(200),
    recipientName: name,
    message: z.string().trim().max(gifting.messageMaxLength).optional(),
    delivery: z.enum(["recipient_email", "buyer_pdf"]),
    recipientEmail: z.string().trim().toLowerCase().email().max(200).optional(),
    /** YYYY-MM-DD in Finnish time; today or later. */
    sendOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    locale: z.enum(routing.locales).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.delivery !== "recipient_email") return;
    if (!v.recipientEmail) ctx.addIssue({ code: "custom", path: ["recipientEmail"], message: "Recipient email is required" });
    if (!v.sendOn) ctx.addIssue({ code: "custom", path: ["sendOn"], message: "Choose a date" });
  });
export type GiftCardPurchaseInput = z.infer<typeof GiftCardPurchaseSchema>;

function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Print sizes a gift card can be bought for (the active print variants), cheapest first. */
export async function giftCardOptions(db?: DbOrTx) {
  const conn = db ?? (await getDb());
  const def = await conn.query.productVariants.findFirst({ where: and(eq(productVariants.isDefault, true), eq(productVariants.active, true)), with: { product: true } });
  if (!def) return [];
  return conn.query.productVariants.findMany({
    where: and(eq(productVariants.productId, def.productId), eq(productVariants.active, true)),
    with: { product: true },
    orderBy: (v, { asc }) => asc(v.priceCents),
  });
}

/** Saves an unpaid card (price from the database) and opens a checkout for it. The code is created only once paid. */
export async function createGiftCardCheckout(input: GiftCardPurchaseInput, now = new Date()) {
  const env = getEnv();
  const db = await getDb();
  const variant = (await giftCardOptions(db)).find((v) => v.sku === input.variantSku);
  if (!variant) throw new AppError("BAD_VARIANT", "Please choose a print size.");

  const today = helsinkiDate(now);
  let sendOn: string | null = null;
  if (input.delivery === "recipient_email") {
    sendOn = input.sendOn!;
    if (sendOn < today || sendOn > addDays(today, gifting.maxScheduleDays)) throw new AppError("GIFT_CARD_BAD_DATE", "Please choose a delivery date from today onwards.");
  }
  const locale = input.locale ?? routing.defaultLocale;
  const [card] = await db
    .insert(giftCards)
    .values({
      variantId: variant.id,
      variantSku: variant.sku,
      priceCents: variant.priceCents,
      currency: variant.currency,
      buyerName: input.buyerName,
      buyerEmail: input.buyerEmail,
      recipientName: input.recipientName,
      recipientEmail: input.delivery === "recipient_email" ? input.recipientEmail! : null,
      message: input.message || null,
      delivery: input.delivery,
      sendOn,
      locale,
      paymentProvider: getPayments().name,
    })
    .returning();

  const t = translatorFor(locale);
  const session = await getPayments().createCheckout({
    kind: "gift_card",
    orderId: card!.id,
    orderNumber: 0,
    currency: variant.currency,
    customerEmail: input.buyerEmail,
    locale,
    lineItems: [
      {
        name: t("giftCard.lineItem", { size: variant.sku.replace(/^PRINT-/, "") }),
        description: t("giftCard.lineItemDescription", { recipient: input.recipientName, product: productName(t, variant.product.slug, variant.product.name) }),
        unitAmountCents: variant.priceCents,
        quantity: 1,
        images: [`${env.APP_URL.replace(/\/$/, "")}/gift/card.png`],
      },
    ],
    successUrl: `${env.APP_URL}/${locale}/gift-card/thanks?gc=${encodeURIComponent(giftCardViewToken(card!.id))}`,
    cancelUrl: `${env.APP_URL}/${locale}/gift-card?cancelled=1`,
  });
  await db.update(giftCards).set({ checkoutSessionId: session.sessionId }).where(eq(giftCards.id, card!.id));
  return { giftCardId: card!.id, url: session.url };
}

/* ------------------------------ Payment events ------------------------------ */

type GiftEffect = { kind: "gift_card_paid"; giftCardId: string } | { kind: "none" };

/** Runs inside handlePaymentEvent's transaction (after its duplicate check). */
export async function applyGiftCardPaymentEvent(tx: DbOrTx, evt: NormalizedPaymentEvent): Promise<GiftEffect> {
  const where = evt.giftCardId ? eq(giftCards.id, evt.giftCardId) : evt.sessionId ? eq(giftCards.checkoutSessionId, evt.sessionId) : null;
  if (!where) return { kind: "none" };
  const [card] = await tx.select().from(giftCards).where(where).for("update");
  if (!card) {
    log.error("payment_event_gift_card_not_found", { eventId: evt.eventId, giftCardId: evt.giftCardId });
    return { kind: "none" };
  }
  if (evt.type === "checkout_paid") {
    if (card.status !== "pending_payment" && card.status !== "cancelled") return { kind: "none" };
    if (evt.amountTotalCents !== null && evt.amountTotalCents !== card.priceCents) {
      // Never issue a card for the wrong amount; the admin sorts it out.
      log.error("gift_card_amount_mismatch", { giftCardId: card.id, expected: card.priceCents, got: evt.amountTotalCents });
      return { kind: "none" };
    }
    const paidAt = new Date();
    const expiresAt = new Date(paidAt);
    expiresAt.setMonth(expiresAt.getMonth() + gifting.giftCardValidityMonths);
    // Retry on the (astronomically unlikely) code collision.
    for (let attempt = 0; ; attempt++) {
      const code = generateGiftCode();
      const clash = await tx.query.giftCards.findFirst({ where: eq(giftCards.code, code), columns: { id: true } });
      if (clash && attempt < 5) continue;
      await tx
        .update(giftCards)
        .set({ status: "active", code, paidAt, expiresAt, paymentIntentId: evt.paymentIntentId, checkoutSessionId: card.checkoutSessionId ?? evt.sessionId })
        .where(eq(giftCards.id, card.id));
      break;
    }
    return { kind: "gift_card_paid", giftCardId: card.id };
  }
  if ((evt.type === "payment_failed" || evt.type === "checkout_expired") && card.status === "pending_payment") {
    await tx.update(giftCards).set({ status: "cancelled" }).where(eq(giftCards.id, card.id));
  }
  return { kind: "none" };
}

/* --------------------------------- Delivery --------------------------------- */

/** Signed link to a card's PDF (emails can be forwarded, so it identifies the card, never a code). */
export function giftCardPdfUrl(id: string) {
  return `${getEnv().APP_URL.replace(/\/$/, "")}/api/gift-cards/pdf?t=${encodeURIComponent(signValue(`gift-pdf:${id}`))}`;
}
export function verifyGiftCardPdfToken(token: string | null) {
  const v = verifySignedValue(token);
  return v?.startsWith("gift-pdf:") ? v.slice("gift-pdf:".length) : null;
}
/** Token for the thank-you page after buying (shows the card's status, never its code). */
export function giftCardViewToken(id: string) {
  return signValue(`gift-view:${id}`);
}
export function verifyGiftCardViewToken(token: string | null | undefined) {
  const v = verifySignedValue(token);
  return v?.startsWith("gift-view:") ? v.slice("gift-view:".length) : null;
}

async function loadCardForEmail(id: string) {
  const db = await getDb();
  return db.query.giftCards.findFirst({ where: eq(giftCards.id, id), with: { variant: { with: { product: true } } } });
}

export type GiftCardForEmail = NonNullable<Awaited<ReturnType<typeof loadCardForEmail>>>;

/**
 * Sends whatever is due for a paid card. Each email is claimed with a
 * conditional update first, so a duplicate webhook or an overlapping cron run
 * can never send it twice. Safe to call any number of times.
 */
export async function deliverGiftCard(id: string, now = new Date()) {
  const db = await getDb();
  const card = await loadCardForEmail(id);
  if (!card?.code || card.status === "pending_payment" || card.status === "cancelled") return;
  const mail = { ...card, pdfUrl: giftCardPdfUrl(card.id) };
  const pdf = async () => ({ filename: `${card.locale === "fi" ? "lahjakortti" : "gift-card"}-${card.code}.pdf`, content: await giftCardPdf(card), contentType: "application/pdf" });

  if (card.delivery === "buyer_pdf") {
    const [claimed] = await db.update(giftCards).set({ sentAt: now }).where(and(eq(giftCards.id, id), isNull(giftCards.sentAt))).returning({ id: giftCards.id });
    if (claimed) await sendSafely(giftCardEmail(card.buyerEmail, mail, "buyer", [await pdf()]));
    return;
  }
  // Straight to the recipient: the buyer gets a receipt now, the recipient the card on the chosen day.
  const [receipt] = await db.update(giftCards).set({ receiptSentAt: now }).where(and(eq(giftCards.id, id), isNull(giftCards.receiptSentAt))).returning({ id: giftCards.id });
  if (receipt) await sendSafely(giftCardReceiptEmail(card.buyerEmail, mail));
  if (card.recipientEmail && card.sendOn && card.sendOn <= helsinkiDate(now)) {
    const [claimed] = await db.update(giftCards).set({ sentAt: now }).where(and(eq(giftCards.id, id), isNull(giftCards.sentAt))).returning({ id: giftCards.id });
    if (claimed) {
      const ok = await sendSafely(giftCardEmail(card.recipientEmail, mail, "recipient", [await pdf()]));
      // Let the next cron run try again if the email provider failed.
      if (!ok) await db.update(giftCards).set({ sentAt: null }).where(eq(giftCards.id, id));
    }
  }
}

/** Cron: emails the cards scheduled for today (or earlier, if a run was missed). */
export async function sendDueGiftCards(now = new Date()) {
  const db = await getDb();
  const due = await db.query.giftCards.findMany({
    where: and(
      eq(giftCards.delivery, "recipient_email" satisfies GiftCardDelivery),
      inArray(giftCards.status, ["active", "reserved", "redeemed"]),
      isNull(giftCards.sentAt),
      lte(giftCards.sendOn, helsinkiDate(now)),
    ),
    columns: { id: true },
    limit: 200,
  });
  for (const c of due) await deliverGiftCard(c.id, now);
  return due.length;
}

/* -------------------------------- Redemption -------------------------------- */

/**
 * Checks a code for the order form and returns the card with the print size it
 * covers. Unknown, unpaid and malformed codes fail alike; used and expired
 * ones get their own message (the codes are far too long to guess).
 */
export async function findUsableGiftCard(rawCode: string, opts: { db?: DbOrTx; profileId?: string | null; now?: Date } = {}) {
  const code = normalizeGiftCode(rawCode);
  const conn = opts.db ?? (await getDb());
  const card = code ? await conn.query.giftCards.findFirst({ where: eq(giftCards.code, code), with: { variant: true } }) : undefined;
  if (!card || card.status === "pending_payment" || card.status === "cancelled") throw new AppError("GIFT_CARD_INVALID", "This gift card code isn't valid.");
  if (card.status === "redeemed") throw new AppError("GIFT_CARD_USED", "This gift card has already been used.", 409);
  if (card.expiresAt && card.expiresAt <= (opts.now ?? new Date())) throw new AppError("GIFT_CARD_EXPIRED", "This gift card has expired.", 409);
  if (card.status === "reserved") {
    // Held by an unpaid order. The same customer may move it to a new order; anyone else has to wait.
    const holder = card.orderId ? await conn.query.orders.findFirst({ where: eq(orders.id, card.orderId), columns: { profileId: true, status: true } }) : null;
    const sameCustomer = holder && opts.profileId && holder.profileId === opts.profileId && holder.status === "pending_payment";
    if (!sameCustomer) throw new AppError("GIFT_CARD_IN_USE", "This gift card is being used in another order right now.", 409);
  }
  return card;
}

/** What a card pays on an order for `chosenPriceCents`: the current price of its own size, never more than the print. */
export async function giftCardCoverCents(card: { variantId: string }, db: DbOrTx) {
  const v = await db.query.productVariants.findFirst({ where: eq(productVariants.id, card.variantId), columns: { priceCents: true } });
  return v?.priceCents ?? 0;
}

/**
 * Holds the card for a new order, inside the order's transaction. If this
 * customer's own unpaid order held it, that order is cancelled first and its
 * checkout returned so the caller can close it once the transaction commits.
 */
export async function reserveGiftCard(tx: DbOrTx, cardId: string, order: { id: string; profileId: string }, now = new Date()) {
  const [card] = await tx.select().from(giftCards).where(eq(giftCards.id, cardId)).for("update");
  if (!card) throw new AppError("GIFT_CARD_INVALID", "This gift card code isn't valid.");
  let releasedSession: string | null = null;
  if (card.status === "reserved" && card.orderId) {
    const [prev] = await tx.select().from(orders).where(eq(orders.id, card.orderId)).for("update");
    if (!prev || prev.profileId !== order.profileId || prev.status !== "pending_payment")
      throw new AppError("GIFT_CARD_IN_USE", "This gift card is being used in another order right now.", 409);
    await tx.update(orders).set({ status: "cancelled" }).where(eq(orders.id, prev.id));
    await tx.insert(orderEvents).values({ orderId: prev.id, type: "cancelled_gift_card_moved", actor: "customer", data: { toOrder: order.id } });
    releasedSession = prev.checkoutSessionId;
  } else if (card.status !== "active") {
    throw new AppError(card.status === "redeemed" ? "GIFT_CARD_USED" : "GIFT_CARD_INVALID", "This gift card can't be used.", 409);
  }
  if (card.expiresAt && card.expiresAt <= now) throw new AppError("GIFT_CARD_EXPIRED", "This gift card has expired.", 409);
  await tx.update(giftCards).set({ status: "reserved", orderId: order.id, reservedAt: now }).where(eq(giftCards.id, card.id));
  return { releasedSession };
}

/** The order holding the card was paid: the card is used. False if the card is no longer held by this order. */
export async function redeemReservedGiftCard(tx: DbOrTx, cardId: string, orderId: string, now = new Date()) {
  const rows = await tx
    .update(giftCards)
    .set({ status: "redeemed", redeemedAt: now })
    .where(and(eq(giftCards.id, cardId), eq(giftCards.orderId, orderId), eq(giftCards.status, "reserved")))
    .returning({ id: giftCards.id });
  return rows.length > 0;
}

/** The order holding the card was not paid (failed, expired, cancelled): the card is usable again. */
export async function releaseGiftCard(tx: DbOrTx, orderId: string) {
  await tx.update(giftCards).set({ status: "active", orderId: null, reservedAt: null }).where(and(eq(giftCards.orderId, orderId), eq(giftCards.status, "reserved")));
}

export async function closeCheckout(sessionId: string | null) {
  if (sessionId) await getPayments().expireCheckout(sessionId);
}

/* ----------------------------------- Admin ---------------------------------- */

export async function listGiftCards() {
  const db = await getDb();
  return db.query.giftCards.findMany({
    where: sql`${giftCards.status} <> 'pending_payment' or ${giftCards.createdAt} > now() - interval '2 days'`,
    orderBy: desc(giftCards.createdAt),
    with: { variant: true },
    limit: 300,
  });
}
