import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { generationOutputs, orderEvents, orderItems, orders, pets, processedEvents, profiles, promoCodes, shipments } from "@/server/db/schema";
import { getStorage } from "@/server/storage";
import { makeTestPhoto, setupTestEnv, teardownTestEnv } from "../helpers";

vi.mock("@/server/jobs", () => ({ enqueueArtwork: vi.fn(async () => undefined), sweepStaleArtworks: vi.fn(async () => 0) }));

const { createUpload, completeUpload } = await import("@/server/pets/service");
const { createArtwork } = await import("@/server/artworks/service");
const { runArtworkPipeline, queueAdminRegeneration } = await import("@/server/generation/pipeline");
const { createOrderAndCheckout, handlePaymentEvent, applyAdminAction, repinOrderToCurrentArtwork, getCheckoutContext } = await import("@/server/orders/service");
const { MockPaymentProvider } = await import("@/server/payments");
const { createPromoCode, setPromoActive } = await import("@/server/promo/service");

let ctx: Awaited<ReturnType<typeof setupTestEnv>>;
let profileId: string;
let artworkId: string;

const customer = { name: "Liisa Virtanen", email: "liisa@example.com", phone: "+358 40 123 4567" };

beforeAll(async () => {
  ctx = await setupTestEnv();
  const [p] = await ctx.db.insert(profiles).values({}).returning();
  profileId = p!.id;
  const photo = await makeTestPhoto();
  const { petId } = await createUpload(profileId, { contentType: "image/jpeg", size: photo.length });
  const pet = await ctx.db.query.pets.findFirst({ where: eq(pets.id, petId) });
  await getStorage().put(pet!.uploadKey, photo, "image/jpeg");
  await completeUpload(profileId, petId);
  const art = await createArtwork(profileId, { petId, characterSlug: "viking-warrior" });
  artworkId = art.id;
  await runArtworkPipeline(artworkId);
});
afterAll(teardownTestEnv);

async function newOrder(overrides: Partial<Parameters<typeof createOrderAndCheckout>[1]> = {}) {
  return createOrderAndCheckout(profileId, {
    artworkId,
    ...customer,
    deliveryMethod: "local_delivery",
    address: { line1: "Kauppakatu 1", postalCode: "40100", city: "Jyväskylä" },
    ...overrides,
  });
}

async function payEvent(orderId: string, outcome: "paid" | "failed" | "expired" = "paid", amount?: number) {
  const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  return MockPaymentProvider.event({ sessionId: order!.checkoutSessionId!, orderId, outcome, amountTotalCents: amount ?? order!.totalCents, currency: "EUR" });
}

describe("checkout", () => {
  it("prices from the DB and pins the exact print file", async () => {
    const { orderId, url } = await newOrder();
    expect(url).toContain("/dev/checkout/mock_cs_");
    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order!.status).toBe("pending_payment");
    expect(order!.totalCents).toBe(6999); // A3 is the default size
    const item = await ctx.db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId) });
    const c = await getCheckoutContext(artworkId, { profileId });
    expect(item!.printKey).toBe(c!.output.printKey);
    expect(item!.printSha256).toBe(c!.output.printSha256);
  });

  it("charges the chosen size and pins a print rendered at that size", async () => {
    const { orderId } = await newOrder({ variantSku: "PRINT-A4" });
    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order!.totalCents).toBe(4999);
    const item = await ctx.db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId) });
    const c = await getCheckoutContext(artworkId, { profileId });
    expect(item!.printKey).not.toBe(c!.output.printKey);
    expect(item!.printKey).toContain("print-a4");
    const meta = await sharp(await getStorage().get(item!.printKey)).metadata();
    expect([meta.width, meta.height]).toEqual([2480, 3508]); // A4 at 300 DPI
    // A second A4 order reuses the same file
    const again = await newOrder({ variantSku: "PRINT-A4" });
    const item2 = await ctx.db.query.orderItems.findFirst({ where: eq(orderItems.orderId, again.orderId) });
    expect(item2!.printSha256).toBe(item!.printSha256);
    await expect(newOrder({ variantSku: "PRINT-XL" })).rejects.toThrow(/print size/);
  });

  it("builds the print file at checkout when the customer orders before it is ready", async () => {
    const c = await getCheckoutContext(artworkId, { profileId });
    // As if the background print step hadn't finished (or had failed).
    await ctx.db
      .update(generationOutputs)
      .set({ upscaledKey: null, printKey: null, printSha256: null })
      .where(eq(generationOutputs.id, c!.output.id));
    expect(await getCheckoutContext(artworkId, { profileId })).not.toBeNull();
    const { orderId } = await newOrder();
    const item = await ctx.db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId) });
    const out = await ctx.db.query.generationOutputs.findFirst({ where: eq(generationOutputs.id, c!.output.id) });
    expect(out!.printKey).toBeTruthy();
    expect(item!.printKey).toBe(out!.printKey);
    expect(item!.printSha256).toBe(out!.printSha256);
  });

  it("only offers home delivery, which needs an address in the delivery area", async () => {
    await expect(newOrder({ address: { line1: "Mannerheimintie 1", postalCode: "00100", city: "Helsinki" } })).rejects.toThrow(/Jyväskylä/);
    await expect(newOrder({ address: undefined })).rejects.toThrow(/address/);
    await expect(newOrder({ deliveryMethod: "pickup", address: undefined })).rejects.toThrow(/delivery option/);
    const c = await getCheckoutContext(artworkId, { profileId });
    expect(c!.methods.map((m) => m.code)).toEqual(["local_delivery"]);
    const { orderId } = await newOrder();
    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order!.deliveryAddress).toMatchObject({ line1: "Kauppakatu 1", postalCode: "40100", city: "Jyväskylä", country: "FI" });
  });

  it("rejects ordering an artwork you don't own (without the share token)", async () => {
    const [stranger] = await ctx.db.insert(profiles).values({}).returning();
    await expect(
      createOrderAndCheckout(stranger!.id, { artworkId, ...customer, deliveryMethod: "local_delivery" }),
    ).rejects.toThrow(/isn't available/);
  });
});

describe("payment webhook", () => {
  it("marks the order paid exactly once even if the event is delivered repeatedly", async () => {
    const { orderId } = await newOrder();
    const evt = await payEvent(orderId);
    const results = await Promise.all([handlePaymentEvent(evt), handlePaymentEvent(evt), handlePaymentEvent(evt)]);
    expect(results.filter((r) => r === "processed")).toHaveLength(1);
    expect(results.filter((r) => r === "duplicate")).toHaveLength(2);
    expect(await handlePaymentEvent(evt)).toBe("duplicate");

    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order!.status).toBe("paid");
    expect(order!.paymentFeeCents).toBeGreaterThan(0);
    const ship = await ctx.db.query.shipments.findMany({ where: eq(shipments.orderId, orderId) });
    expect(ship).toHaveLength(1);
    const paidEvents = (await ctx.db.query.orderEvents.findMany({ where: eq(orderEvents.orderId, orderId) })).filter((e) => e.type === "paid");
    expect(paidEvents).toHaveLength(1);
    // exactly one confirmation email
    expect(order!.orderNumber).toBeGreaterThanOrEqual(1001); // numbering starts at 1001 (migration 0002)
    expect(ctx.email.sent.filter((m) => m.subject === `Maksu vastaanotettu – tilaus #${order!.orderNumber}`)).toHaveLength(1);
  });

  it("does not record the event if the business update fails (so the provider retries)", async () => {
    const { orderId } = await newOrder();
    const evt = await payEvent(orderId);
    const bad = { ...evt, orderId: "00000000-0000-0000-0000-000000000000", sessionId: null };
    expect(await handlePaymentEvent(bad)).toBe("order_not_found");
    // order_not_found commits the event row (nothing to retry); a thrown error must not:
    const { getDb } = await import("@/server/db/client");
    const db = await getDb();
    const spy = vi.spyOn(db, "transaction").mockRejectedValueOnce(new Error("db down"));
    const evt2 = { ...evt, eventId: "evt_crash_test" };
    await expect(handlePaymentEvent(evt2)).rejects.toThrow("db down");
    spy.mockRestore();
    expect(await ctx.db.query.processedEvents.findFirst({ where: eq(processedEvents.eventId, "evt_crash_test") })).toBeUndefined();
    expect(await handlePaymentEvent(evt2)).toBe("processed");
  });

  it("puts the order on hold when the paid amount doesn't match", async () => {
    const { orderId } = await newOrder();
    await handlePaymentEvent(await payEvent(orderId, "paid", 100));
    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order!.status).toBe("on_hold");
  });

  it("cancels pending orders when checkout expires", async () => {
    const { orderId } = await newOrder();
    await handlePaymentEvent(await payEvent(orderId, "expired"));
    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order!.status).toBe("cancelled");
  });
});

describe("promo codes", () => {
  it("takes the percentage off, charges the discounted price and counts the use once paid", async () => {
    await createPromoCode({ code: "WELCOME20", percentOff: 20, maxRedemptions: 1 });
    await expect(createPromoCode({ code: "WELCOME20", percentOff: 10 })).rejects.toThrow(/already exists/);
    const { orderId } = await newOrder({ promoCode: " welcome20 " });
    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order).toMatchObject({ subtotalCents: 6999, discountCents: 1400, totalCents: 5599, promoCode: "WELCOME20" });
    // An unpaid order doesn't use up the code
    let promo = await ctx.db.query.promoCodes.findFirst({ where: eq(promoCodes.code, "WELCOME20") });
    expect(promo!.redemptionCount).toBe(0);
    const evt = await payEvent(orderId);
    expect(evt.amountTotalCents).toBe(5599);
    await handlePaymentEvent(evt);
    await handlePaymentEvent(evt);
    expect((await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) }))!.status).toBe("paid");
    promo = await ctx.db.query.promoCodes.findFirst({ where: eq(promoCodes.code, "WELCOME20") });
    expect(promo!.redemptionCount).toBe(1);
    // Max uses reached
    await expect(newOrder({ promoCode: "WELCOME20" })).rejects.toThrow(/isn't valid/);
  });

  it("completes a 100% off order with free delivery without payment, within the code's limit", async () => {
    await createPromoCode({ code: "FREEPRINT", percentOff: 100, maxRedemptions: 1 });
    const { orderId, url } = await newOrder({ promoCode: "FREEPRINT" });
    expect(url).toContain(`/order/success?order=${orderId}`);
    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order).toMatchObject({ status: "paid", paymentStatus: "paid", paymentProvider: "free", checkoutSessionId: null, discountCents: 6999, totalCents: 0, promoCode: "FREEPRINT" });
    expect(order!.confirmationEmailSentAt).not.toBeNull();
    expect(await ctx.db.query.shipments.findFirst({ where: eq(shipments.orderId, orderId) })).toBeTruthy();
    expect((await ctx.db.query.promoCodes.findFirst({ where: eq(promoCodes.code, "FREEPRINT") }))!.redemptionCount).toBe(1);
    await expect(newOrder({ promoCode: "FREEPRINT" })).rejects.toThrow(/isn't valid/);
  });

  it("rejects unknown, inactive and expired codes", async () => {
    await expect(newOrder({ promoCode: "NOPE" })).rejects.toThrow(/isn't valid/);
    const off = await createPromoCode({ code: "OFF10", percentOff: 10 });
    await setPromoActive(off.id, false);
    await expect(newOrder({ promoCode: "OFF10" })).rejects.toThrow(/isn't valid/);
    await createPromoCode({ code: "OLD10", percentOff: 10, expiresAt: new Date(Date.now() - 1000) });
    await expect(newOrder({ promoCode: "OLD10" })).rejects.toThrow(/isn't valid/);
  });
});

describe("admin fulfilment", () => {
  it("walks the manual fulfilment flow and rejects invalid transitions", async () => {
    const { orderId } = await newOrder();
    await expect(applyAdminAction(orderId, "approve", "admin:test")).rejects.toThrow(/pending_payment/);
    await handlePaymentEvent(await payEvent(orderId));
    await expect(applyAdminAction(orderId, "mark_delivered", "admin:test")).rejects.toThrow();
    await applyAdminAction(orderId, "approve", "admin:test");
    await applyAdminAction(orderId, "start_printing", "admin:test");
    await applyAdminAction(orderId, "mark_ready", "admin:test");
    await applyAdminAction(orderId, "out_for_delivery", "admin:test");
    await applyAdminAction(orderId, "mark_delivered", "admin:test");
    const order = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(order!.status).toBe("delivered");
    expect(order!.deliveredAt).toBeTruthy();
    const ship = await ctx.db.query.shipments.findFirst({ where: eq(shipments.orderId, orderId) });
    expect(ship!.status).toBe("delivered");
    expect(ctx.email.sent.some((m) => m.subject.startsWith("Lemmikkimuotokuvasi on valmis"))).toBe(true);
  });

  it("keeps the paid print file pinned after a regeneration until an admin re-pins", async () => {
    const { orderId } = await newOrder();
    await handlePaymentEvent(await payEvent(orderId));
    const before = await ctx.db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId) });
    await queueAdminRegeneration(artworkId);
    await runArtworkPipeline(artworkId);
    const still = await ctx.db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId) });
    expect(still!.printKey).toBe(before!.printKey);
    await repinOrderToCurrentArtwork(orderId, "admin:test");
    const after = await ctx.db.query.orderItems.findFirst({ where: eq(orderItems.orderId, orderId) });
    expect(after!.printKey).not.toBe(before!.printKey);
  });
});
