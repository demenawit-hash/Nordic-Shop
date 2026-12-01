import { describe, expect, it } from "vitest";
import { beforeOrderDeadline, christmas, christmasSeason, formatDeadline, helsinkiDate } from "@/config/christmas";
import { generateGiftCode, normalizeGiftCode, verifyGiftCardPdfToken, giftCardPdfUrl } from "@/server/gift-cards/service";
import { giftCardPdf } from "@/server/gift-cards/pdf";
import { computeOrderTotals } from "@/server/orders/pricing";

describe("gift card codes", () => {
  it("are long, readable and unique", () => {
    const codes = new Set(Array.from({ length: 2000 }, generateGiftCode));
    expect(codes.size).toBe(2000);
    for (const c of codes) expect(c).toMatch(/^NORD-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}(-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}){2}$/);
  });

  it("accept any case, spacing and dashes", () => {
    expect(normalizeGiftCode(" nord 7kq4 x9pm h2tr ")).toBe("NORD-7KQ4-X9PM-H2TR");
    expect(normalizeGiftCode("7KQ4X9PMH2TR")).toBe("NORD-7KQ4-X9PM-H2TR");
    expect(normalizeGiftCode("NORD-7KQ4-X9PM")).toBeNull();
    expect(normalizeGiftCode("NORD-0OI1-X9PM-H2TR")).toBeNull();
    expect(normalizeGiftCode("'; drop table gift_cards; --")).toBeNull();
  });

  it("PDF links are signed", () => {
    const url = giftCardPdfUrl("3f1c4a8e-0000-4000-8000-000000000001");
    const t = new URL(url).searchParams.get("t");
    expect(verifyGiftCardPdfToken(t)).toBe("3f1c4a8e-0000-4000-8000-000000000001");
    expect(verifyGiftCardPdfToken(`${t}x`)).toBeNull();
  });
});

describe("prices with a gift card", () => {
  it("covers the print up to the card's value, never delivery or wrapping", () => {
    expect(computeOrderTotals({ unitPriceCents: 6999, quantity: 1, deliveryFeeCents: 0, giftCardCoverCents: 4999 })).toMatchObject({ giftCardCreditCents: 4999, totalCents: 2000 });
    expect(computeOrderTotals({ unitPriceCents: 4999, quantity: 1, deliveryFeeCents: 0, giftCardCoverCents: 6999 })).toMatchObject({ giftCardCreditCents: 4999, totalCents: 0 });
    expect(computeOrderTotals({ unitPriceCents: 4999, quantity: 1, deliveryFeeCents: 500, giftCardCoverCents: 4999, giftWrapCents: 300 })).toMatchObject({ totalCents: 800, giftWrapCents: 300 });
  });

  it("never leaves a total Stripe can't charge", () => {
    // A €0.30 wrap on a fully covered print: charge Stripe's €0.50 minimum instead of failing.
    expect(computeOrderTotals({ unitPriceCents: 4999, quantity: 1, deliveryFeeCents: 0, giftCardCoverCents: 4999, giftWrapCents: 30 })).toMatchObject({ giftCardCreditCents: 4979, totalCents: 50 });
  });
});

describe("Christmas switch", () => {
  it("is on only inside the season (Finnish dates)", () => {
    expect(christmasSeason(new Date(`${christmas.season.start}T12:00:00+02:00`))).toBe(true);
    expect(christmasSeason(new Date(`${christmas.season.end}T23:30:00+02:00`))).toBe(true);
    // 1 January 00:30 in Finland is still 31 December in UTC.
    const [y] = christmas.season.end.split("-").map(Number);
    expect(christmasSeason(new Date(`${y! + 1}-01-01T00:30:00+02:00`))).toBe(false);
    expect(helsinkiDate(new Date(`${y! + 1}-01-01T00:30:00+02:00`))).toBe(`${y! + 1}-01-01`);
  });

  it("the deadline lasts until midnight in Finland", () => {
    expect(beforeOrderDeadline(new Date(`${christmas.orderDeadline}T23:59:00+02:00`))).toBe(true);
    const next = new Date(`${christmas.orderDeadline}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    expect(beforeOrderDeadline(new Date(`${next.toISOString().slice(0, 10)}T00:01:00+02:00`))).toBe(false);
  });

  it("formats the deadline per language", () => {
    expect(formatDeadline("fi", "2026-12-15")).toBe("15.12.");
    expect(formatDeadline("en", "2026-12-15")).toBe("Dec 15");
  });
});

describe("gift card PDF", () => {
  it("renders a PDF, dropping characters the PDF fonts can't show", async () => {
    const pdf = await giftCardPdf({
      code: "NORD-7KQ4-X9PM-H2TR",
      locale: "fi",
      recipientName: "Äijä Öhman 🐶",
      buyerName: "Zoë 李",
      message: "Hyvää joulua! “Nappi” pääsee seinälle – 100 € arvoinen hetki. ".repeat(4),
      variantSku: "PRINT-A4",
      expiresAt: new Date("2027-12-03T10:00:00Z"),
      paidAt: new Date("2026-12-03T10:00:00Z"),
    });
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
  });
});
