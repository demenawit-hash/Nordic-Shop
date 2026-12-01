import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { gifting, helsinkiDate } from "@/config/christmas";
import { giftCards, orderEvents, orders, pets, profiles } from "@/server/db/schema";
import { getStorage } from "@/server/storage";
import { makeTestPhoto, setupTestEnv, teardownTestEnv } from "../helpers";

vi.mock("@/server/jobs", () => ({ enqueueArtwork: vi.fn(async () => undefined), sweepStaleArtworks: vi.fn(async () => 0) }));

const { createUpload, completeUpload } = await import("@/server/pets/service");
const { createArtwork } = await import("@/server/artworks/service");
const { runArtworkPipeline } = await import("@/server/generation/pipeline");
const { createOrderAndCheckout, handlePaymentEvent, applyAdminAction } = await import("@/server/orders/service");
const { MockPaymentProvider } = await import("@/server/payments");
const { createPromoCode } = await import("@/server/promo/service");
const gc = await import("@/server/gift-cards/service");

let ctx: Awaited<ReturnType<typeof setupTestEnv>>;

const customer = { name: "Liisa Virtanen", email: "liisa@example.com", phone: "+358 40 123 4567" };
const buyer = { buyerName: "Matti Meikäläinen", buyerEmail: "matti@example.com", recipientName: "Aino", message: "Hyvää joulua! Nyt Nappikin pääsee seinälle." };

/** A customer (browser session) with a finished portrait they can order. */
async function customerWithArtwork() {
  const [p] = await ctx.db.insert(profiles).values({}).returning();
  const photo = await makeTestPhoto();
  const { petId } = await createUpload(p!.id, { contentType: "image/jpeg", size: photo.length });
  const pet = await ctx.db.query.pets.findFirst({ where: eq(pets.id, petId) });
  await getStorage().put(pet!.uploadKey, photo, "image/jpeg");
  await completeUpload(p!.id, petId);
  const art = await createArtwork(p!.id, { petId, characterSlug: "viking-warrior" });
  await runArtworkPipeline(art.id);
  return { profileId: p!.id, artworkId: art.id };
}

let alice: Awaited<ReturnType<typeof customerWithArtwork>>;
let bob: Awaited<ReturnType<typeof customerWithArtwork>>;

function order(who: typeof alice, overrides: Partial<Parameters<typeof createOrderAndCheckout>[1]> = {}) {
  return createOrderAndCheckout(who.profileId, {
    artworkId: who.artworkId,
    ...customer,
    deliveryMethod: "local_delivery",
    address: { line1: "Kauppakatu 1", postalCode: "40100", city: "Jyväskylä" },
    ...overrides,
  });
}

async function payOrder(orderId: string, outcome: "paid" | "failed" | "expired" = "paid") {
  const o = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  return handlePaymentEvent(MockPaymentProvider.event({ sessionId: o!.checkoutSessionId!, orderId, outcome, amountTotalCents: o!.totalCents, currency: "EUR" }));
}

async function payCardEvent(giftCardId: string, outcome: "paid" | "failed" | "expired" = "paid", amount?: number) {
  const c = await ctx.db.query.giftCards.findFirst({ where: eq(giftCards.id, giftCardId) });
  return MockPaymentProvider.event({ sessionId: c!.checkoutSessionId!, giftCardId, outcome, amountTotalCents: amount ?? c!.priceCents, currency: "EUR" });
}

/** Buys and pays a card; returns its row (with the code). */
async function buyCard(sku: "PRINT-A4" | "PRINT-A3", extra: Partial<Parameters<typeof gc.createGiftCardCheckout>[0]> = {}) {
  const { giftCardId } = await gc.createGiftCardCheckout({ variantSku: sku, ...buyer, delivery: "buyer_pdf", locale: "fi", ...extra });
  await handlePaymentEvent(await payCardEvent(giftCardId));
  return (await ctx.db.query.giftCards.findFirst({ where: eq(giftCards.id, giftCardId) }))!;
}

const card = (id: string) => ctx.db.query.giftCards.findFirst({ where: eq(giftCards.id, id) });
const getOrder = (id: string) => ctx.db.query.orders.findFirst({ where: eq(orders.id, id) });

beforeAll(async () => {
  ctx = await setupTestEnv();
  alice = await customerWithArtwork();
  bob = await customerWithArtwork();
});
afterAll(teardownTestEnv);
beforeEach(() => {
  ctx.email.sent = [];
});

describe("buying a gift card", () => {
  it("takes the price from the database, creates the code only once paid, and emails the buyer a PDF", async () => {
    const { giftCardId, url } = await gc.createGiftCardCheckout({ variantSku: "PRINT-A4", ...buyer, delivery: "buyer_pdf", locale: "fi" });
    expect(url).toContain("/dev/checkout/mock_cs_");
    let c = await card(giftCardId);
    expect(c).toMatchObject({ status: "pending_payment", code: null, priceCents: 4999, variantSku: "PRINT-A4" });

    const evt = await payCardEvent(giftCardId);
    expect(await handlePaymentEvent(evt)).toBe("processed");
    c = await card(giftCardId);
    expect(c!.status).toBe("active");
    expect(c!.code).toMatch(/^NORD-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    const months = (c!.expiresAt!.getFullYear() - c!.paidAt!.getFullYear()) * 12 + c!.expiresAt!.getMonth() - c!.paidAt!.getMonth();
    expect(months).toBe(gifting.giftCardValidityMonths);

    expect(ctx.email.sent).toHaveLength(1);
    const mail = ctx.email.sent[0]!;
    expect(mail.to).toBe("matti@example.com");
    expect(mail.html).toContain(c!.code!);
    expect(mail.html).toContain("Aino");
    expect(mail.html).toContain("Nappikin pääsee seinälle");
    expect(mail.attachments?.[0]?.filename).toBe(`lahjakortti-${c!.code}.pdf`);
    expect(Buffer.from(mail.attachments![0]!.content).subarray(0, 5).toString()).toBe("%PDF-");

    // Stripe retries the same event: no second code, no second email.
    expect(await handlePaymentEvent(evt)).toBe("duplicate");
    expect((await card(giftCardId))!.code).toBe(c!.code);
    expect(ctx.email.sent).toHaveLength(1);
  });

  it("never issues a card when the paid amount doesn't match", async () => {
    const { giftCardId } = await gc.createGiftCardCheckout({ variantSku: "PRINT-A3", ...buyer, delivery: "buyer_pdf" });
    await handlePaymentEvent(await payCardEvent(giftCardId, "paid", 100));
    expect(await card(giftCardId)).toMatchObject({ status: "pending_payment", code: null });
    expect(ctx.email.sent).toHaveLength(0);
  });

  it("an unpaid (expired) checkout never becomes a card", async () => {
    const { giftCardId } = await gc.createGiftCardCheckout({ variantSku: "PRINT-A3", ...buyer, delivery: "buyer_pdf" });
    await handlePaymentEvent(await payCardEvent(giftCardId, "expired"));
    expect(await card(giftCardId)).toMatchObject({ status: "cancelled", code: null });
  });

  it("validates the form on the server", async () => {
    expect(() => gc.GiftCardPurchaseSchema.parse({ variantSku: "PRINT-A4", ...buyer, delivery: "recipient_email" })).toThrow();
    expect(() => gc.GiftCardPurchaseSchema.parse({ variantSku: "PRINT-A4", ...buyer, buyerEmail: "nope", delivery: "buyer_pdf" })).toThrow();
    expect(() => gc.GiftCardPurchaseSchema.parse({ variantSku: "PRINT-A4", ...buyer, message: "x".repeat(gifting.messageMaxLength + 1), delivery: "buyer_pdf" })).toThrow();
    await expect(gc.createGiftCardCheckout({ variantSku: "PRINT-XXL", ...buyer, delivery: "buyer_pdf" })).rejects.toThrow(/print size/);
    await expect(gc.createGiftCardCheckout({ variantSku: "PRINT-A4", ...buyer, delivery: "recipient_email", recipientEmail: "aino@example.com", sendOn: "2020-01-01" })).rejects.toMatchObject({ code: "GIFT_CARD_BAD_DATE" });
  });

  it("emails a scheduled card to the recipient on the chosen day, exactly once; the buyer gets a receipt right away", async () => {
    const now = new Date("2026-12-03T10:00:00Z");
    const { giftCardId } = await gc.createGiftCardCheckout(
      { variantSku: "PRINT-A3", ...buyer, delivery: "recipient_email", recipientEmail: "aino@example.com", sendOn: "2026-12-24", locale: "en" },
      now,
    );
    await handlePaymentEvent(await payCardEvent(giftCardId));
    const c = await card(giftCardId);
    expect(ctx.email.sent.map((m) => m.to)).toEqual(["matti@example.com"]);
    expect(ctx.email.sent[0]!.subject).toMatch(/scheduled/);
    expect(ctx.email.sent[0]!.html).toContain(c!.code!);
    expect(c!.sentAt).toBeNull();

    expect(await gc.sendDueGiftCards(new Date("2026-12-23T12:00:00Z"))).toBe(0);
    // 24.12. 05:00 in Finland (03:00 UTC, when the cron runs)
    expect(await gc.sendDueGiftCards(new Date("2026-12-24T03:00:00Z"))).toBe(1);
    const toAino = ctx.email.sent.filter((m) => m.to === "aino@example.com");
    expect(toAino).toHaveLength(1);
    expect(toAino[0]!.subject).toMatch(/Matti Meikäläinen sent you a gift card/);
    expect(toAino[0]!.attachments?.[0]?.filename).toBe(`gift-card-${c!.code}.pdf`);
    expect(await gc.sendDueGiftCards(new Date("2026-12-24T09:00:00Z"))).toBe(0);
    expect(ctx.email.sent.filter((m) => m.to === "aino@example.com")).toHaveLength(1);
  });

  it("sends a card dated today straight away", async () => {
    const today = helsinkiDate();
    await buyCard("PRINT-A4", { delivery: "recipient_email", recipientEmail: "aino@example.com", sendOn: today });
    expect(ctx.email.sent.map((m) => m.to).sort()).toEqual(["aino@example.com", "matti@example.com"]);
  });
});

describe("redeeming a gift card", () => {
  it("pays for its own size in full: the order skips payment and the card is used up", async () => {
    const c = await buyCard("PRINT-A3");
    // The code works however it is typed.
    const typed = c.code!.toLowerCase().replaceAll("-", " ");
    expect((await gc.findUsableGiftCard(typed)).id).toBe(c.id);
    const { orderId, url } = await order(alice, { variantSku: "PRINT-A3", giftCardCode: typed });
    expect(url).toContain(`/order/success?order=${orderId}`);
    const o = await getOrder(orderId);
    expect(o).toMatchObject({ status: "paid", paymentProvider: "free", subtotalCents: 6999, giftCardCreditCents: 6999, totalCents: 0, giftCardId: c.id });
    expect(await card(c.id)).toMatchObject({ status: "redeemed", orderId });
    expect(o!.confirmationEmailSentAt).not.toBeNull();
  });

  it("can be used only once", async () => {
    const c = await buyCard("PRINT-A4");
    await order(alice, { variantSku: "PRINT-A4", giftCardCode: c.code! });
    await expect(gc.findUsableGiftCard(c.code!)).rejects.toMatchObject({ code: "GIFT_CARD_USED" });
    await expect(order(bob, { variantSku: "PRINT-A4", giftCardCode: c.code! })).rejects.toMatchObject({ code: "GIFT_CARD_USED" });
    await expect(order(alice, { variantSku: "PRINT-A4", giftCardCode: c.code! })).rejects.toMatchObject({ code: "GIFT_CARD_USED" });
  });

  it("an A4 card on an A3 order pays the A4 price; the customer pays only the difference", async () => {
    const c = await buyCard("PRINT-A4");
    const { orderId, url } = await order(alice, { variantSku: "PRINT-A3", giftCardCode: c.code! });
    expect(url).toContain("/dev/checkout/");
    let o = await getOrder(orderId);
    expect(o).toMatchObject({ status: "pending_payment", subtotalCents: 6999, giftCardCreditCents: 4999, totalCents: 2000 });
    // Held while unpaid: nobody else can use it meanwhile.
    expect(await card(c.id)).toMatchObject({ status: "reserved", orderId });
    await expect(order(bob, { variantSku: "PRINT-A3", giftCardCode: c.code! })).rejects.toMatchObject({ code: "GIFT_CARD_IN_USE" });

    await payOrder(orderId);
    o = await getOrder(orderId);
    expect(o).toMatchObject({ status: "paid", totalCents: 2000 });
    expect(await card(c.id)).toMatchObject({ status: "redeemed", orderId });
  });

  it("an A3 card on an A4 order covers it fully (no change given)", async () => {
    const c = await buyCard("PRINT-A3");
    const { orderId } = await order(alice, { variantSku: "PRINT-A4", giftCardCode: c.code! });
    expect(await getOrder(orderId)).toMatchObject({ status: "paid", subtotalCents: 4999, giftCardCreditCents: 4999, totalCents: 0 });
  });

  it("is given back when the payment for the difference fails, and can then be used", async () => {
    const c = await buyCard("PRINT-A4");
    const { orderId } = await order(alice, { variantSku: "PRINT-A3", giftCardCode: c.code! });
    await payOrder(orderId, "failed");
    expect((await getOrder(orderId))!.status).toBe("cancelled");
    expect(await card(c.id)).toMatchObject({ status: "active", orderId: null });
    const again = await order(bob, { variantSku: "PRINT-A4", giftCardCode: c.code! });
    expect((await getOrder(again.orderId))!.status).toBe("paid");
  });

  it("moves to the same customer's new order, and an old checkout paid afterwards is held for review", async () => {
    const c = await buyCard("PRINT-A4");
    const first = await order(alice, { variantSku: "PRINT-A3", giftCardCode: c.code! });
    // The customer went back and changed their mind: the card follows them.
    expect((await gc.findUsableGiftCard(c.code!, { profileId: alice.profileId })).id).toBe(c.id);
    const second = await order(alice, { variantSku: "PRINT-A4", giftCardCode: c.code! });
    expect((await getOrder(first.orderId))!.status).toBe("cancelled");
    expect(await card(c.id)).toMatchObject({ status: "redeemed", orderId: second.orderId });

    // The first Stripe checkout is somehow paid anyway: never two prints for one card.
    await payOrder(first.orderId);
    expect((await getOrder(first.orderId))!.status).toBe("on_hold");
    const events = await ctx.db.query.orderEvents.findMany({ where: eq(orderEvents.orderId, first.orderId) });
    expect(events.map((e) => e.type)).toContain("gift_card_unavailable");
  });

  it("is given back when the admin cancels the unpaid order", async () => {
    const c = await buyCard("PRINT-A4");
    const { orderId } = await order(alice, { variantSku: "PRINT-A3", giftCardCode: c.code! });
    await applyAdminAction(orderId, "cancel", "owner@example.com");
    expect(await card(c.id)).toMatchObject({ status: "active", orderId: null });
  });

  it("rejects expired, unknown and unpaid cards, and promo codes on the same order", async () => {
    const c = await buyCard("PRINT-A4");
    await ctx.db.update(giftCards).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(giftCards.id, c.id));
    await expect(order(alice, { variantSku: "PRINT-A4", giftCardCode: c.code! })).rejects.toMatchObject({ code: "GIFT_CARD_EXPIRED" });
    await expect(gc.findUsableGiftCard("NORD-2222-3333-4444")).rejects.toMatchObject({ code: "GIFT_CARD_INVALID" });
    await expect(gc.findUsableGiftCard("not a code")).rejects.toMatchObject({ code: "GIFT_CARD_INVALID" });
    const unpaid = await gc.createGiftCardCheckout({ variantSku: "PRINT-A4", ...buyer, delivery: "buyer_pdf" });
    expect((await card(unpaid.giftCardId))!.code).toBeNull();

    const fresh = await buyCard("PRINT-A4");
    await createPromoCode({ code: "XMAS10", percentOff: 10 });
    await expect(order(alice, { promoCode: "XMAS10", giftCardCode: fresh.code! })).rejects.toMatchObject({ code: "PROMO_WITH_GIFT_CARD" });
    expect(await card(fresh.id)).toMatchObject({ status: "active" });
  });
});

describe("gift options on an order", () => {
  it("saves wrapping, the message and 'hide prices', with the wrap price from config", async () => {
    const original = gifting.giftWrapPriceCents;
    gifting.giftWrapPriceCents = 300;
    try {
      const { orderId } = await order(alice, { variantSku: "PRINT-A4", gift: { wrap: true, message: "Hyvää joulua, mummo!", hidePrices: true } });
      expect(await getOrder(orderId)).toMatchObject({
        isGift: true,
        giftWrap: true,
        giftWrapCents: 300,
        giftMessage: "Hyvää joulua, mummo!",
        hidePrices: true,
        totalCents: 4999 + 300,
      });
      await payOrder(orderId);
      expect((await getOrder(orderId))!.status).toBe("paid");
      const confirmation = ctx.email.sent.find((m) => m.subject.includes("#"));
      expect(confirmation?.html).toContain("Hyvää joulua, mummo!");
    } finally {
      gifting.giftWrapPriceCents = original;
    }
  });

  it("a plain order is unchanged", async () => {
    const { orderId } = await order(bob);
    expect(await getOrder(orderId)).toMatchObject({ isGift: false, giftWrap: false, giftWrapCents: 0, giftMessage: null, hidePrices: false, giftCardId: null, totalCents: 6999 });
  });
});
