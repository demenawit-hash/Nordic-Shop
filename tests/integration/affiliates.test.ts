import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { affiliateClicks, affiliateCommissions, affiliatePartners, orders, pets, profiles } from "@/server/db/schema";
import { getStorage } from "@/server/storage";
import { makeTestPhoto, setupTestEnv, teardownTestEnv } from "../helpers";

vi.mock("@/server/jobs", () => ({ enqueueArtwork: vi.fn(async () => undefined), sweepStaleArtworks: vi.fn(async () => 0) }));

const { createUpload, completeUpload } = await import("@/server/pets/service");
const { createArtwork } = await import("@/server/artworks/service");
const { runArtworkPipeline } = await import("@/server/generation/pipeline");
const { createOrderAndCheckout, handlePaymentEvent, applyAdminAction } = await import("@/server/orders/service");
const { MockPaymentProvider } = await import("@/server/payments");
const { createPromoCode } = await import("@/server/promo/service");
const aff = await import("@/server/affiliates/service");
const { GET: refRoute } = await import("@/app/api/ref/route");
const { referralRedirect } = await import("@/lib/referral-redirect");

let ctx: Awaited<ReturnType<typeof setupTestEnv>>;
let profileId: string;
let artworkId: string;

const customer = { name: "Liisa Virtanen", email: "liisa@example.com", phone: "+358 40 123 4567" };
const address = { line1: "Kauppakatu 1", postalCode: "40100", city: "Jyväskylä" };

beforeAll(async () => {
  ctx = await setupTestEnv();
  const [p] = await ctx.db.insert(profiles).values({}).returning();
  profileId = p!.id;
  const photo = await makeTestPhoto();
  const { petId } = await createUpload(profileId, { contentType: "image/jpeg", size: photo.length });
  const pet = await ctx.db.query.pets.findFirst({ where: eq(pets.id, petId) });
  await getStorage().put(pet!.uploadKey, photo, "image/jpeg");
  await completeUpload(profileId, petId);
  artworkId = (await createArtwork(profileId, { petId, characterSlug: "viking-warrior" })).id;
  await runArtworkPipeline(artworkId);
});
afterAll(teardownTestEnv);

const partner = (name: string, commissionPercent = 20) => aff.createPartner({ businessName: name, commissionPercent, contactName: null, email: null, phone: null, location: "Jyväskylä", notes: null, codePrefix: null });

/** A visit through ?ref=<code> via the real route; returns the referral cookie the browser would keep. */
async function visit(code: string, cookie?: string) {
  const req = new NextRequest(`http://localhost:3000/api/ref?code=${encodeURIComponent(code)}&next=%2Fen%2Fcreate`, { headers: cookie ? { cookie: `${aff.REF_COOKIE}=${cookie}` } : {} });
  const res = await refRoute(req);
  return { res, cookie: res.cookies.get(aff.REF_COOKIE)?.value ?? cookie };
}

/** Places an order the way /api/orders does: the referral comes only from the cookie. */
async function order(refCookie?: string, overrides: Record<string, unknown> = {}) {
  const referral = await aff.resolveReferral(refCookie);
  return createOrderAndCheckout(profileId, { artworkId, ...customer, deliveryMethod: "local_delivery", address, ...overrides }, referral);
}

async function pay(orderId: string, outcome: "paid" | "failed" | "expired" = "paid") {
  const o = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  return MockPaymentProvider.event({ sessionId: o!.checkoutSessionId!, orderId, outcome, amountTotalCents: o!.totalCents, currency: "EUR" });
}

const commissionsOf = (orderId: string) => ctx.db.query.affiliateCommissions.findMany({ where: eq(affiliateCommissions.orderId, orderId) });

describe("partners and links", () => {
  it("1. creates a partner with a unique, non-guessable link code", async () => {
    const a = await partner("Ruff Ruff Trimmaamo");
    const b = await partner("Ruff Ruff Trimmaamo");
    expect(a.code).toMatch(/^ruff-ruff-trimmaamo-[a-z2-9]{5}$/);
    expect(b.code).not.toBe(a.code);
    expect(a.commissionBps).toBe(2000);
    expect(aff.affiliateLink(a.code)).toBe(`http://localhost:3000/?ref=${a.code}`);
    // As the admin API does: through the schema.
    const custom = await aff.createPartner(aff.CreatePartnerSchema.parse({ businessName: "Koirakammari Oy", codePrefix: "Koirakammari", commissionPercent: 12.5, contactName: "Aino", email: " AINO@Example.com", phone: "", location: null, notes: "" }));
    expect(custom.code).toMatch(/^koirakammari-[a-z2-9]{5}$/);
    expect(custom.commissionBps).toBe(1250);
    expect(custom).toMatchObject({ email: "aino@example.com", phone: null, notes: null });
    expect(() => aff.CreatePartnerSchema.parse({ businessName: "X Oy", commissionPercent: 120 })).toThrow();
  });

  it("the middleware sends ?ref visits to the referral route and keeps the page", async () => {
    const res = referralRedirect(new NextRequest("http://localhost:3000/en/create?ref=Abc-123&utm_source=fb"))!;
    expect(referralRedirect(new NextRequest("http://localhost:3000/en/create"))).toBeNull();
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/api/ref");
    expect(loc.searchParams.get("code")).toBe("Abc-123");
    expect(loc.searchParams.get("next")).toBe("/en/create?utm_source=fb");
  });

  it("2. a visit through the link records a click and stores a signed referral cookie", async () => {
    const p = await partner("Turkkiverstas");
    const { res, cookie } = await visit(p.code);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("http://localhost:3000/en/create");
    expect(cookie).toBeTruthy();
    const opts = res.cookies.get(aff.REF_COOKIE)!;
    expect(opts.httpOnly).toBe(true);
    expect(opts.maxAge).toBe(30 * 24 * 3600);
    expect(await ctx.db.select().from(affiliateClicks).where(eq(affiliateClicks.partnerId, p.id))).toHaveLength(1);
    // Repeat visits the same day count once.
    await visit(p.code, cookie);
    expect(await ctx.db.select().from(affiliateClicks).where(eq(affiliateClicks.partnerId, p.id))).toHaveLength(1);
  });

  it("ignores unknown, malformed and inactive codes, bots, and off-site redirects", async () => {
    const p = await partner("Hidden Groomer");
    await aff.setPartnerActive(p.id, false);
    for (const code of ["nope-zzzzz", "<script>", p.code]) expect((await visit(code)).cookie).toBeUndefined();
    const bot = await refRoute(new NextRequest(`http://localhost:3000/api/ref?code=${p.code}`, { headers: { "user-agent": "facebookexternalhit/1.1" } }));
    expect(bot.cookies.get(aff.REF_COOKIE)).toBeUndefined();
    const evil = await refRoute(new NextRequest("http://localhost:3000/api/ref?code=x&next=%2F%2Fevil.example"));
    expect(evil.headers.get("location")).toBe("http://localhost:3000/");
  });

  it("rejects tampered cookies", async () => {
    const p = await partner("Tamper Test");
    const { cookie } = await visit(p.code);
    const other = await partner("Someone Else");
    const forged = cookie!.replace(p.id, other.id);
    expect(await aff.resolveReferral(forged)).toBeNull();
    expect(await aff.resolveReferral("garbage")).toBeNull();
    expect(await aff.resolveReferral(cookie)).toMatchObject({ partnerId: p.id });
  });
});

describe("attribution and commissions", () => {
  it("3–5. a referred, paid order is attributed and earns the right commission", async () => {
    const p = await partner("Paid Groomer", 20);
    const { cookie } = await visit(p.code);
    const { orderId } = await order(cookie);
    const o = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(o).toMatchObject({ affiliatePartnerId: p.id, affiliateCommissionBps: 2000 });
    // Not paid yet: no commission.
    expect(await commissionsOf(orderId)).toHaveLength(0);
    await handlePaymentEvent(await pay(orderId));
    const [c] = await commissionsOf(orderId);
    expect(c).toMatchObject({ partnerId: p.id, partnerName: "Paid Groomer", orderTotalCents: 6999, baseCents: 6999, commissionBps: 2000, commissionCents: 1400, status: "pending", currency: "EUR" });
  });

  it("6. an order without a referral works as before and has no commission", async () => {
    const { orderId } = await order(undefined);
    await handlePaymentEvent(await pay(orderId));
    const o = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    expect(o).toMatchObject({ status: "paid", affiliatePartnerId: null });
    expect(await commissionsOf(orderId)).toHaveLength(0);
  });

  it("7. failed and expired payments earn no commission", async () => {
    const p = await partner("Unlucky Groomer");
    const { cookie } = await visit(p.code);
    for (const outcome of ["failed", "expired"] as const) {
      const { orderId } = await order(cookie);
      await handlePaymentEvent(await pay(orderId, outcome));
      expect((await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) }))!.status).toBe("cancelled");
      expect(await commissionsOf(orderId)).toHaveLength(0);
    }
    const detail = await aff.getPartnerDetail(p.id);
    expect(detail!.stats.orders).toBe(0);
    expect(detail!.unpaidOrders).toHaveLength(2);
  });

  it("8. a refund reverses the commission; cancelling a paid order does too", async () => {
    const p = await partner("Refund Groomer");
    const { cookie } = await visit(p.code);
    const { orderId } = await order(cookie);
    await handlePaymentEvent(await pay(orderId));
    await applyAdminAction(orderId, "mark_refunded", "admin");
    const [c] = await commissionsOf(orderId);
    expect(c).toMatchObject({ status: "reversed", reversalReason: "Order refunded" });
    const stats = (await aff.getPartnerDetail(p.id))!.stats;
    expect(stats).toMatchObject({ orders: 0, revenueCents: 0, commissionCents: 0, pendingCents: 0 });

    // A paid order whose amount didn't match goes on hold; cancelling it reverses the commission.
    const { orderId: held } = await order(cookie);
    const evt = await pay(held);
    await handlePaymentEvent({ ...evt, amountTotalCents: 100 });
    expect((await commissionsOf(held))[0]!.status).toBe("pending");
    await applyAdminAction(held, "cancel", "admin");
    expect((await commissionsOf(held))[0]!.status).toBe("reversed");
  });

  it("8b. refunding an order whose commission was already paid flags it to deduct later", async () => {
    const p = await partner("Paid Then Refunded");
    const { cookie } = await visit(p.code);
    const { orderId } = await order(cookie);
    await handlePaymentEvent(await pay(orderId));
    const [c] = await commissionsOf(orderId);
    await aff.recordPayout(p.id, { commissionIds: [c!.id], paidAt: new Date("2026-11-01T12:00:00Z"), note: "Transfer" }, "admin");
    await applyAdminAction(orderId, "mark_refunded", "admin");
    const [after] = await commissionsOf(orderId);
    expect(after!.status).toBe("reversed");
    expect(after!.reversalReason).toMatch(/already paid.*2026-11-01/);
    expect((await aff.getPartnerDetail(p.id))!.stats).toMatchObject({ paidCents: 0, owedBackCents: 1400 });
  });

  it("9. repeated and concurrent payment webhooks create one commission", async () => {
    const p = await partner("Webhook Groomer");
    const { cookie } = await visit(p.code);
    const { orderId } = await order(cookie);
    const evt = await pay(orderId);
    await Promise.all([handlePaymentEvent(evt), handlePaymentEvent(evt), handlePaymentEvent(evt)]);
    await handlePaymentEvent({ ...evt, eventId: "evt_retry_with_new_id" });
    const o = await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    await ctx.db.transaction((tx) => aff.recordCommissionForPaidOrder(tx, o!));
    expect(await commissionsOf(orderId)).toHaveLength(1);
  });

  it("10. last click wins between partners", async () => {
    const first = await partner("First Groomer");
    const second = await partner("Second Groomer");
    const a = await visit(first.code);
    const b = await visit(second.code, a.cookie);
    const { orderId } = await order(b.cookie);
    await handlePaymentEvent(await pay(orderId));
    expect((await commissionsOf(orderId))[0]!.partnerId).toBe(second.id);
    // An unknown code doesn't wipe the existing referral.
    const c = await visit("unknown-code", b.cookie);
    expect(c.cookie).toBe(b.cookie);
  });

  it("11. changing the rate doesn't touch existing commissions", async () => {
    const p = await partner("Rate Change Groomer", 20);
    const { cookie } = await visit(p.code);
    const { orderId: before } = await order(cookie);
    await handlePaymentEvent(await pay(before));
    await aff.updatePartner(p.id, { businessName: "Rate Change Groomer", commissionPercent: 10, contactName: null, email: null, phone: null, location: null, notes: null });
    const { orderId: afterChange } = await order(cookie);
    await handlePaymentEvent(await pay(afterChange));
    expect((await commissionsOf(before))[0]).toMatchObject({ commissionBps: 2000, commissionCents: 1400 });
    expect((await commissionsOf(afterChange))[0]).toMatchObject({ commissionBps: 1000, commissionCents: 700 });
  });

  it("12. an inactive partner gets no new orders; reactivated, it does again", async () => {
    const p = await partner("Paused Groomer");
    const { cookie } = await visit(p.code);
    await aff.setPartnerActive(p.id, false);
    const { orderId } = await order(cookie);
    await handlePaymentEvent(await pay(orderId));
    expect((await ctx.db.query.orders.findFirst({ where: eq(orders.id, orderId) }))!.affiliatePartnerId).toBeNull();
    expect(await commissionsOf(orderId)).toHaveLength(0);
    await aff.setPartnerActive(p.id, true);
    expect(await aff.resolveReferral(cookie)).toMatchObject({ partnerId: p.id });
  });

  it("expires the referral after the attribution window", async () => {
    const p = await partner("Old Visit Groomer");
    const { cookie } = await visit(p.code);
    const in29 = new Date(Date.now() + 29 * 24 * 3600_000);
    const in31 = new Date(Date.now() + 31 * 24 * 3600_000);
    expect(await aff.resolveReferral(cookie, undefined, in29)).not.toBeNull();
    expect(await aff.resolveReferral(cookie, undefined, in31)).toBeNull();
  });

  it("commission is on the print revenue after discounts, not delivery; free orders earn nothing", async () => {
    expect(aff.computeCommission({ totalCents: 5899, deliveryFeeCents: 500 }, 2000)).toEqual({ baseCents: 5399, commissionCents: 1080 });
    const p = await partner("Promo Groomer", 20);
    const { cookie } = await visit(p.code);
    await createPromoCode({ code: "HALF50", percentOff: 50 });
    const { orderId } = await order(cookie, { promoCode: "HALF50" });
    await handlePaymentEvent(await pay(orderId));
    expect((await commissionsOf(orderId))[0]).toMatchObject({ orderTotalCents: 3499, baseCents: 3499, commissionCents: 700 });
    await createPromoCode({ code: "GIFT100", percentOff: 100, maxRedemptions: 1 });
    const free = await order(cookie, { promoCode: "GIFT100" });
    expect((await commissionsOf(free.orderId))[0]).toMatchObject({ orderTotalCents: 0, commissionCents: 0, status: "pending" });
  });
});

describe("commission management", () => {
  it("approves, pays out and reports per partner", async () => {
    const p = await partner("Payout Groomer", 20);
    const { cookie } = await visit(p.code);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { orderId } = await order(cookie);
      await handlePaymentEvent(await pay(orderId));
      ids.push((await commissionsOf(orderId))[0]!.id);
    }
    await aff.applyCommissionAction(ids[0]!, "approve");
    await expect(aff.applyCommissionAction(ids[0]!, "approve")).rejects.toThrow(/approve/);
    const payout = await aff.recordPayout(p.id, { commissionIds: [ids[0]!, ids[1]!], paidAt: new Date("2026-11-15T12:00:00Z"), note: "MobilePay" }, "owner@example.com");
    expect(payout.amountCents).toBe(2800);
    // Already paid: can't be paid twice.
    await expect(aff.recordPayout(p.id, { commissionIds: [ids[0]!], paidAt: new Date(), note: null }, "owner")).rejects.toThrow(/pending or approved/);
    // Another partner's commission can't be paid from this partner.
    const other = await partner("Other Payout Groomer");
    await expect(aff.recordPayout(other.id, { commissionIds: [ids[2]!], paidAt: new Date(), note: null }, "owner")).rejects.toThrow(/weren't found/);

    const d = (await aff.getPartnerDetail(p.id))!;
    expect(d.stats).toMatchObject({ clicks: 1, orders: 3, revenueCents: 3 * 6999, commissionCents: 4200, pendingCents: 1400, paidCents: 2800, conversionRate: 3 });
    expect(d.payouts).toHaveLength(1);
    expect(d.payouts[0]).toMatchObject({ amountCents: 2800, note: "MobilePay", recordedBy: "owner@example.com" });
    const ranked = await aff.listPartnersWithStats();
    expect(ranked[0]!.stats.revenueCents).toBeGreaterThanOrEqual(ranked[1]!.stats.revenueCents);
  });

  it("partner records live in the database", async () => {
    const rows = await ctx.db.select().from(affiliatePartners);
    expect(rows.length).toBeGreaterThan(5);
  });
});
