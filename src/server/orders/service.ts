import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { characterName, deliveryName, productName, variantName } from "@/i18n/catalog";
import { intlLocale, routing } from "@/i18n/routing";
import { translatorFor } from "@/i18n/translator";
import { z } from "zod";
import { gifting } from "@/config/christmas";
import { getEnv, postalPrefixes } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { formatPrice } from "@/lib/utils";
import { log } from "@/lib/logger";
import { track } from "@/server/analytics";
import { getDb, type DbOrTx } from "@/server/db/client";
import {
  artworks,
  deliveryMethods,
  generationOutputs,
  generations,
  orderEvents,
  orderItems,
  orders,
  processedEvents,
  productVariants,
  profiles,
  shipments,
  type DeliveryAddress,
  type OrderStatus,
} from "@/server/db/schema";
import { sendSafely } from "@/server/email";
import { petPhotoEmailUrl } from "@/server/email/assets";
import { adminEmail, orderConfirmationEmail, orderReadyEmail } from "@/server/email/templates";
import { getPayments } from "@/server/payments";
import type { NormalizedPaymentEvent } from "@/server/payments/types";
import { canView } from "@/server/artworks/service";
import { findUsablePromo, redeemPromo, redeemPromoWithinLimit } from "@/server/promo/service";
import { recordCommissionForPaidOrder, reverseCommissionForOrder, type Referral } from "@/server/affiliates/service";
import { ensurePrintMaster, ensureVariantPrint } from "@/server/generation/pipeline";
import {
  applyGiftCardPaymentEvent,
  closeCheckout,
  deliverGiftCard,
  findUsableGiftCard,
  giftCardCoverCents,
  redeemReservedGiftCard,
  releaseGiftCard,
  reserveGiftCard,
} from "@/server/gift-cards/service";
import { getStorage } from "@/server/storage";
import { orderArtImageUrl } from "./assets";
import { computeOrderTotals, estimatePaymentFee, postalCodeAllowed } from "./pricing";
import { ADMIN_ACTIONS, assertTransition, type AdminOrderAction } from "./state";

export const CheckoutSchema = z
  .object({
    artworkId: z.string().uuid(),
    token: z.string().max(100).optional(),
    name: z.string().trim().min(2, "Please enter your name").max(100),
    email: z.string().trim().toLowerCase().email("Please enter a valid email").max(200),
    phone: z
      .string()
      .trim()
      .min(6, "Please enter your phone number")
      .max(30)
      .regex(/^[+\d][\d\s-]+$/, "Please enter a valid phone number"),
    deliveryMethod: z.string().min(1).max(40),
    /** Print size; the default variant (A3) when omitted. */
    variantSku: z.string().min(1).max(40).optional(),
    address: z
      .object({
        line1: z.string().trim().min(3, "Please enter your street address").max(200),
        line2: z.string().trim().max(200).optional(),
        postalCode: z.string().trim().max(10),
        city: z.string().trim().min(2, "Please enter your city").max(100),
        notes: z.string().trim().max(500).optional(),
      })
      .optional(),
    utm: z.record(z.string().max(200)).optional(),
    promoCode: z.string().trim().max(40).optional(),
    /** Gift card code; checked and held on the server. Can't be combined with a promo code. */
    giftCardCode: z.string().trim().max(40).optional(),
    /** "Is this a gift?" options. The wrap price comes from config, never from the form. */
    gift: z
      .object({
        wrap: z.boolean(),
        message: z.string().trim().max(gifting.messageMaxLength).optional(),
        hidePrices: z.boolean(),
      })
      .strict()
      .optional(),
    /** Display language for Stripe Checkout and the return pages; never affects price or fulfilment. */
    locale: z.enum(routing.locales).optional(),
  })
  .strict();
export type CheckoutInput = z.infer<typeof CheckoutSchema>;

/** Everything the order page needs; prices always come from the DB. */
export async function getCheckoutContext(artworkId: string, viewer: { profileId?: string | null; token?: string | null }) {
  const db = await getDb();
  const art = await db.query.artworks.findFirst({ where: eq(artworks.id, artworkId), with: { character: true, pet: true } });
  if (!art || !canView(art, viewer) || art.status !== "ready" || !art.selectedOutputId) return null;
  const output = await db.query.generationOutputs.findFirst({ where: eq(generationOutputs.id, art.selectedOutputId), with: { generation: true } });
  // The print file may still be rendering; createOrderAndCheckout waits for (or builds) it.
  if (!output?.previewKey) return null;
  const variant = await db.query.productVariants.findFirst({
    where: and(eq(productVariants.isDefault, true), eq(productVariants.active, true)),
    with: { product: true },
  });
  if (!variant) return null;
  // All sizes of the product, cheapest first (A4, A3).
  const variants = await db.query.productVariants.findMany({
    where: and(eq(productVariants.productId, variant.productId), eq(productVariants.active, true)),
    with: { product: true },
    orderBy: (v, { asc }) => asc(v.priceCents),
  });
  const methods = await db.query.deliveryMethods.findMany({ where: eq(deliveryMethods.active, true), orderBy: (d, { asc }) => asc(d.sortOrder) });
  return { artwork: art, output, variant, variants, methods };
}

/**
 * `referral` comes from the signed referral cookie, resolved server-side by
 * resolveReferral(); it is never read from the order form.
 */
export async function createOrderAndCheckout(profileId: string, input: CheckoutInput, referral: Referral | null = null) {
  const env = getEnv();
  const db = await getDb();
  const ctx = await getCheckoutContext(input.artworkId, { profileId, token: input.token });
  if (!ctx) throw new AppError("NOT_AVAILABLE", "This artwork isn't available to order.", 404);

  const variant = input.variantSku ? ctx.variants.find((v) => v.sku === input.variantSku) : ctx.variant;
  if (!variant) throw new AppError("BAD_VARIANT", "Please choose a print size.");
  const method = ctx.methods.find((m) => m.code === input.deliveryMethod);
  if (!method) throw new AppError("BAD_DELIVERY", "Please choose a delivery option.");

  let address: DeliveryAddress | null = null;
  if (method.requiresAddress) {
    if (!input.address) throw new AppError("ADDRESS_REQUIRED", "Please enter your delivery address.");
    if (!postalCodeAllowed(input.address.postalCode, postalPrefixes(env)))
      throw new AppError("OUT_OF_AREA", "Sorry, we currently only deliver in the Jyväskylä area.");
    address = { ...input.address, postalCode: input.address.postalCode.replace(/\s+/g, ""), country: "FI" };
  }

  if (input.promoCode && input.giftCardCode) throw new AppError("PROMO_WITH_GIFT_CARD", "A promo code and a gift card can't be used on the same order.");
  const promo = input.promoCode ? await findUsablePromo(input.promoCode, db) : null;
  const giftCard = input.giftCardCode ? await findUsableGiftCard(input.giftCardCode, { db, profileId }) : null;
  const gift = input.gift ?? null;
  const totals = computeOrderTotals({
    unitPriceCents: variant.priceCents,
    quantity: 1,
    deliveryFeeCents: method.feeCents,
    percentOff: promo?.percentOff ?? 0,
    giftCardCoverCents: giftCard ? await giftCardCoverCents(giftCard, db) : 0,
    giftWrapCents: gift?.wrap ? gifting.giftWrapPriceCents : 0,
  });
  // The exact print file for the chosen size (rendered now for non-default sizes).
  const print = await ensureVariantPrint(ctx.output, ctx.artwork.id, ctx.output.generation.attempt, variant);
  const aiCost = await db
    .select({ total: sql<number>`coalesce(sum(${generations.costCents}), 0)` })
    .from(generations)
    .where(eq(generations.artworkId, ctx.artwork.id));

  const locale = input.locale ?? routing.defaultLocale;
  // A 100% code or a gift card covering everything: nothing to charge, so the order is paid now and Stripe is skipped.
  const free = totals.totalCents === 0;
  let releasedSession: string | null = null;
  const order = await db.transaction(async (tx) => {
    const [o] = await tx
      .insert(orders)
      .values({
        profileId,
        status: "pending_payment",
        currency: variant.currency,
        ...totals,
        promoCode: promo?.code ?? null,
        giftCardId: giftCard?.id ?? null,
        isGift: !!gift,
        giftWrap: !!gift?.wrap,
        giftMessage: gift?.message || null,
        hidePrices: !!gift?.hidePrices,
        deliveryMethodCode: method.code,
        deliveryAddress: address,
        customerName: input.name,
        customerEmail: input.email,
        customerPhone: input.phone,
        locale,
        paymentProvider: free ? "free" : getPayments().name,
        utm: input.utm ?? null,
        affiliatePartnerId: referral?.partnerId ?? null,
        affiliateClickId: referral?.clickId ?? null,
        affiliateCommissionBps: referral?.commissionBps ?? null,
        aiCostCents: Number(aiCost[0]?.total ?? 0),
        productCostCents: variant.unitCostCents,
        deliveryCostCents: method.costCents,
      })
      .returning();
    // Pin the exact print file the customer saw and is paying for.
    await tx.insert(orderItems).values({
      orderId: o!.id,
      variantId: variant.id,
      artworkId: ctx.artwork.id,
      generationOutputId: ctx.output.id,
      quantity: 1,
      unitPriceCents: variant.priceCents,
      productName: `${variant.product.name} — ${variant.name}`,
      printKey: print.printKey,
      printSha256: print.printSha256,
    });
    await tx.insert(orderEvents).values({
      orderId: o!.id,
      type: "created",
      actor: "customer",
      data: {
        total: totals.totalCents,
        ...(promo ? { promoCode: promo.code, discount: totals.discountCents } : {}),
        ...(giftCard ? { giftCard: giftCard.code, giftCardCredit: totals.giftCardCreditCents } : {}),
      },
    });
    // Hold the card for this order until it is paid (single use, checked under a row lock).
    if (giftCard) releasedSession = (await reserveGiftCard(tx, giftCard.id, { id: o!.id, profileId })).releasedSession;
    await tx.update(profiles).set({ email: input.email, name: input.name, phone: input.phone }).where(eq(profiles.id, profileId));
    if (free) {
      // Redeem atomically so a used-up code can't hand out more free prints than its limit (rolls the order back).
      if (promo && !(await redeemPromoWithinLimit(tx, promo.code))) throw new AppError("PROMO_INVALID", "This promo code isn't valid.");
      if (giftCard && !(await redeemReservedGiftCard(tx, giftCard.id, o!.id))) throw new AppError("GIFT_CARD_IN_USE", "This gift card is being used in another order right now.", 409);
      const [paid] = await tx
        .update(orders)
        .set({ status: "paid", paymentStatus: "paid", paidAt: new Date(), paymentFeeCents: 0 })
        .where(eq(orders.id, o!.id))
        .returning();
      await tx.insert(shipments).values({ orderId: o!.id, method: method.code, status: "pending" }).onConflictDoNothing();
      await tx.insert(orderEvents).values({ orderId: o!.id, type: "paid", actor: giftCard ? "gift_card" : "promo", data: { amount: 0, ...(promo ? { promoCode: promo.code } : {}), ...(giftCard ? { giftCard: giftCard.code } : {}) } });
      await recordCommissionForPaidOrder(tx, paid!);
      return paid!;
    }
    return o!;
  });

  // The customer's earlier unpaid checkout that held this card can't be paid any more.
  await closeCheckout(releasedSession);

  if (free) {
    await afterPaid(order.id);
    await track("checkout_started", profileId, { order_id: order.id, product: variant.sku, price: 0, character: ctx.artwork.character.slug });
    return { orderId: order.id, url: `${env.APP_URL}/${locale}/order/success?order=${order.id}` };
  }

  const t = translatorFor(locale);
  const lineItems = [
    {
      name: t("catalog.lineItem", {
        product: productName(t, variant.product.slug, variant.product.name),
        character: characterName(t, ctx.artwork.character.slug, ctx.artwork.character.name),
      }),
      description: promo
        ? `${variantName(t, variant.sku, variant.name)} · ${t("order.promoLine", { code: promo.code, percent: promo.percentOff })}`
        : giftCard
          ? `${variantName(t, variant.sku, variant.name)} · ${t("order.giftCardLine", { amount: formatPrice(totals.giftCardCreditCents, order.currency, intlLocale(locale)) })}`
          : variantName(t, variant.sku, variant.name),
      // Stripe is charged the discounted price, so its total always equals the order total.
      unitAmountCents: variant.priceCents - totals.discountCents - totals.giftCardCreditCents,
      quantity: 1,
      images: [orderArtImageUrl(order.id)],
    },
    ...(totals.giftWrapCents > 0 ? [{ name: t("order.giftWrap"), unitAmountCents: totals.giftWrapCents, quantity: 1 }] : []),
    ...(method.feeCents > 0 ? [{ name: deliveryName(t, method.code, method.name), unitAmountCents: method.feeCents, quantity: 1 }] : []),
  ];
  const session = await getPayments().createCheckout({
    orderId: order.id,
    orderNumber: order.orderNumber,
    currency: order.currency,
    customerEmail: input.email,
    lineItems,
    locale,
    successUrl: `${env.APP_URL}/${locale}/order/success?order=${order.id}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${env.APP_URL}/${locale}/order/${ctx.artwork.id}?cancelled=1${input.token ? `&t=${encodeURIComponent(input.token)}` : ""}`,
  });
  await db.update(orders).set({ checkoutSessionId: session.sessionId }).where(eq(orders.id, order.id));
  await track("checkout_started", profileId, { order_id: order.id, product: variant.sku, price: totals.totalCents / 100, character: ctx.artwork.character.slug });
  return { orderId: order.id, url: session.url };
}

async function appendEvent(tx: DbOrTx, orderId: string, type: string, actor: string, data?: Record<string, unknown>) {
  await tx.insert(orderEvents).values({ orderId, type, actor, data: data ?? null });
}

export type PaymentEventResult = "processed" | "duplicate" | "ignored" | "order_not_found";

/**
 * Idempotent payment webhook handling. The processed_events row is inserted
 * in the SAME transaction as the business update, so an event is only marked
 * processed if the order update committed (and a crash means Stripe retries).
 */
export async function handlePaymentEvent(evt: NormalizedPaymentEvent): Promise<PaymentEventResult> {
  const db = await getDb();
  const env = getEnv();
  if (evt.type === "ignored") return "ignored";

  type Effect = { kind: "paid" | "gift_card_paid" | "none"; orderId?: string; giftCardId?: string };
  const result = await db.transaction(async (tx): Promise<{ r: PaymentEventResult; effect: Effect }> => {
    const inserted = await tx
      .insert(processedEvents)
      .values({ provider: evt.provider, eventId: evt.eventId, eventType: evt.rawType })
      .onConflictDoNothing()
      .returning({ id: processedEvents.id });
    if (inserted.length === 0) return { r: "duplicate", effect: { kind: "none" } };

    // A gift card purchase rather than a print order.
    if (evt.giftCardId) {
      const effect = await applyGiftCardPaymentEvent(tx, evt);
      return { r: "processed", effect: effect.kind === "gift_card_paid" ? { kind: "gift_card_paid", giftCardId: effect.giftCardId } : { kind: "none" } };
    }

    const where = evt.orderId ? eq(orders.id, evt.orderId) : evt.sessionId ? eq(orders.checkoutSessionId, evt.sessionId) : null;
    if (!where) return { r: "order_not_found", effect: { kind: "none" } };
    const rows = await tx.select().from(orders).where(where).for("update");
    const order = rows[0];
    if (!order) {
      log.error("payment_event_order_not_found", { eventId: evt.eventId, orderId: evt.orderId });
      return { r: "order_not_found", effect: { kind: "none" } };
    }

    if (evt.type === "checkout_paid") {
      if (order.paymentStatus === "paid") return { r: "processed", effect: { kind: "none" } };
      const amountMismatch = evt.amountTotalCents !== null && evt.amountTotalCents !== order.totalCents;
      // The gift card was moved to a newer order before this older checkout got paid: the admin must sort it out.
      const giftCardLost = order.giftCardId ? !(await redeemReservedGiftCard(tx, order.giftCardId, order.id)) : false;
      const target: OrderStatus = amountMismatch || giftCardLost ? "on_hold" : "paid";
      if (order.status !== "pending_payment" && order.status !== "cancelled") {
        log.warn("payment_for_non_pending_order", { orderId: order.id, status: order.status });
      }
      const [paidOrder] = await tx
        .update(orders)
        .set({
          status: target,
          paymentStatus: "paid",
          paidAt: new Date(),
          paymentIntentId: evt.paymentIntentId,
          checkoutSessionId: order.checkoutSessionId ?? evt.sessionId,
          paymentFeeCents: estimatePaymentFee(order.totalCents, env.PAYMENT_FEE_PERCENT, env.PAYMENT_FEE_FIXED_CENTS),
        })
        .where(eq(orders.id, order.id))
        .returning();
      // Same transaction as the payment: the commission exists exactly when the order is paid.
      await recordCommissionForPaidOrder(tx, paidOrder!);
      await tx.insert(shipments).values({ orderId: order.id, method: order.deliveryMethodCode, status: "pending" }).onConflictDoNothing();
      if (order.promoCode) await redeemPromo(tx, order.promoCode);
      await appendEvent(tx, order.id, amountMismatch ? "payment_amount_mismatch" : "paid", evt.provider, { eventId: evt.eventId, amount: evt.amountTotalCents });
      if (amountMismatch) log.error("payment_amount_mismatch", { orderId: order.id, expected: order.totalCents, got: evt.amountTotalCents });
      if (giftCardLost) {
        await appendEvent(tx, order.id, "gift_card_unavailable", evt.provider, { giftCardId: order.giftCardId });
        log.error("payment_gift_card_unavailable", { orderId: order.id, giftCardId: order.giftCardId });
      }
      return { r: "processed", effect: { kind: "paid", orderId: order.id } };
    }

    if (evt.type === "checkout_awaiting_payment") {
      await appendEvent(tx, order.id, "awaiting_async_payment", evt.provider, { eventId: evt.eventId });
      return { r: "processed", effect: { kind: "none" } };
    }

    if (evt.type === "payment_failed" || evt.type === "checkout_expired") {
      if (order.status === "pending_payment") {
        await tx
          .update(orders)
          .set({ status: "cancelled", paymentStatus: evt.type === "payment_failed" ? "failed" : order.paymentStatus })
          .where(eq(orders.id, order.id));
        await releaseGiftCard(tx, order.id);
      }
      await appendEvent(tx, order.id, evt.type, evt.provider, { eventId: evt.eventId });
      return { r: "processed", effect: { kind: "none" } };
    }
    return { r: "ignored", effect: { kind: "none" } };
  });

  // Side effects only after commit.
  if (result.effect.kind === "paid" && result.effect.orderId) await afterPaid(result.effect.orderId);
  if (result.effect.kind === "gift_card_paid" && result.effect.giftCardId) await deliverGiftCard(result.effect.giftCardId);
  return result.r;
}

async function afterPaid(orderId: string) {
  const db = await getDb();
  const env = getEnv();
  const [order] = await db
    .update(orders)
    .set({ confirmationEmailSentAt: new Date() })
    .where(and(eq(orders.id, orderId), isNull(orders.confirmationEmailSentAt)))
    .returning();
  if (!order) return;
  // The claim above makes this the only send for this order, even if the provider delivers the event twice.
  const item = await db.query.orderItems.findFirst({ where: eq(orderItems.orderId, order.id), with: { artwork: { with: { pet: true, character: true } }, variant: true } });
  const art = item?.artwork;
  await sendSafely(
    orderConfirmationEmail(order.customerEmail, {
      ...order,
      paidAt: order.paidAt ?? new Date(),
      petName: art?.pet.name ?? null,
      character: { slug: art?.character.slug ?? "", name: art?.character.name ?? "" },
      petPhotoUrl: art?.pet.imageKey ? petPhotoEmailUrl(order.id) : null,
      size: item?.variant ? { sku: item.variant.sku, name: item.variant.name } : null,
    }),
  );
  if (env.ADMIN_NOTIFY_EMAIL) {
    await sendSafely(
      adminEmail(env.ADMIN_NOTIFY_EMAIL, `New paid order #${order.orderNumber}`, [`${order.customerName} · ${order.deliveryMethodCode}`], `${env.APP_URL}/admin/orders/${order.id}`),
    );
  }
  await track("purchase_completed", order.profileId, { order_id: order.id, price: order.totalCents / 100, delivery_method: order.deliveryMethodCode, ...(order.utm ?? {}) });
}

export async function getCustomerOrder(orderId: string, profileId: string | null) {
  if (!profileId) return null;
  const db = await getDb();
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, orderId), eq(orders.profileId, profileId)),
    columns: { id: true, orderNumber: true, status: true, paymentStatus: true, totalCents: true, currency: true, deliveryMethodCode: true, customerEmail: true },
  });
  if (!order) return null;
  // The portrait being ordered, shown framed on the thank-you page.
  const item = await db.query.orderItems.findFirst({ where: eq(orderItems.orderId, order.id), with: { output: true } });
  const previewKey = item?.output.previewKey;
  return { ...order, imageUrl: previewKey ? await getStorage().signedUrl(previewKey, 3600) : null };
}

/* ---------------------------------- Admin ---------------------------------- */

export async function applyAdminAction(orderId: string, action: AdminOrderAction, actor: string) {
  const db = await getDb();
  const def = ADMIN_ACTIONS[action];
  const effect = await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order) throw new AppError("NOT_FOUND", "Order not found", 404);
    const shipment = await tx.query.shipments.findFirst({ where: eq(shipments.orderId, orderId) });
    if (action === "out_for_delivery" && (order.status !== "ready" || shipment?.status !== "ready"))
      throw new AppError("INVALID_TRANSITION", "Order must be ready before it goes out for delivery.", 409);
    if (def.to) {
      try {
        assertTransition(order.status, def.to);
      } catch {
        throw new AppError("INVALID_TRANSITION", `Can't ${def.label.toLowerCase()} an order that is ${order.status}.`, 409);
      }
      const now = new Date();
      await tx
        .update(orders)
        .set({
          status: def.to,
          ...(def.to === "approved" ? { approvedAt: now } : {}),
          ...(def.to === "delivered" ? { deliveredAt: now } : {}),
          ...(def.to === "refunded" ? { paymentStatus: "refunded" as const } : {}),
        })
        .where(eq(orders.id, orderId));
      // An unpaid order that is cancelled gives its gift card back.
      if (def.to === "cancelled" && order.paymentStatus !== "paid") await releaseGiftCard(tx, orderId);
      // A refund, or cancelling an order that was paid, takes back the partner's commission.
      if (def.to === "refunded" || (def.to === "cancelled" && order.paymentStatus === "paid")) {
        await reverseCommissionForOrder(tx, orderId, def.to === "refunded" ? "Order refunded" : "Order cancelled after payment");
      }
    }
    if (def.shipment) {
      await tx
        .insert(shipments)
        .values({ orderId, method: order.deliveryMethodCode, status: def.shipment, deliveredAt: def.shipment === "delivered" ? new Date() : null })
        .onConflictDoUpdate({ target: shipments.orderId, set: { status: def.shipment, deliveredAt: def.shipment === "delivered" ? new Date() : null } });
    }
    await appendEvent(tx, orderId, action, actor);
    return { sendReady: action === "mark_ready" };
  });

  if (effect.sendReady) {
    const [order] = await db
      .update(orders)
      .set({ readyEmailSentAt: new Date() })
      .where(and(eq(orders.id, orderId), isNull(orders.readyEmailSentAt)))
      .returning();
    if (order) await sendSafely(orderReadyEmail(order.customerEmail, order));
  }
}

export async function updateAdminOrderFields(
  orderId: string,
  fields: { adminNotes?: string | null; adCostCents?: number | null; feedback?: Record<string, unknown> | null },
  actor: string,
) {
  const db = await getDb();
  await db.update(orders).set(fields).where(eq(orders.id, orderId));
  await db.insert(orderEvents).values({ orderId, type: "notes_updated", actor });
}

/** Admin: pin the artwork's current selected output to the order (after a regeneration). */
export async function repinOrderToCurrentArtwork(orderId: string, actor: string) {
  const db = await getDb();
  const item = await db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId) });
  if (!item) throw new AppError("NOT_FOUND", "Order item not found", 404);
  const art = await db.query.artworks.findFirst({ where: eq(artworks.id, item.artworkId) });
  if (!art?.selectedOutputId || art.status !== "ready") throw new AppError("NOT_READY", "The artwork has no finished output to use.", 409);
  const out = await db.query.generationOutputs.findFirst({ where: eq(generationOutputs.id, art.selectedOutputId) });
  if (!out) throw new AppError("NOT_READY", "Print file missing.", 409);
  const print = out.printKey && out.printSha256 ? out : await ensurePrintMaster(out.id);
  await db.update(orderItems).set({ generationOutputId: out.id, printKey: print.printKey!, printSha256: print.printSha256! }).where(eq(orderItems.id, item.id));
  await db.insert(orderEvents).values({ orderId, type: "print_file_repinned", actor, data: { outputId: out.id } });
}

export async function listOrders(filter?: OrderStatus | "active") {
  const db = await getDb();
  const activeStatuses: OrderStatus[] = ["paid", "approved", "printing", "ready", "on_hold"];
  return db.query.orders.findMany({
    where: filter === "active" ? sql`${orders.status} in ${activeStatuses}` : filter ? eq(orders.status, filter) : undefined,
    orderBy: desc(orders.createdAt),
    with: { items: true, shipment: true },
    limit: 200,
  });
}
