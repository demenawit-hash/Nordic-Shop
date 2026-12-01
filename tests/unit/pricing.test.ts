import { describe, expect, it } from "vitest";
import { computeOrderTotals, contributionMargin, estimatePaymentFee, postalCodeAllowed } from "@/server/orders/pricing";

describe("pricing", () => {
  it("computes totals in integer cents", () => {
    expect(computeOrderTotals({ unitPriceCents: 3900, quantity: 1, deliveryFeeCents: 0 })).toMatchObject({ giftCardCreditCents: 0, giftWrapCents: 0, subtotalCents: 3900, discountCents: 0, deliveryFeeCents: 0, totalCents: 3900 });
    expect(computeOrderTotals({ unitPriceCents: 3900, quantity: 2, deliveryFeeCents: 500 }).totalCents).toBe(8300);
  });
  it("takes a percentage off the prints but not delivery", () => {
    expect(computeOrderTotals({ unitPriceCents: 5499, quantity: 1, deliveryFeeCents: 500, percentOff: 20 })).toMatchObject({ giftCardCreditCents: 0, giftWrapCents: 0, subtotalCents: 5499, discountCents: 1100, deliveryFeeCents: 500, totalCents: 4899 });
    expect(() => computeOrderTotals({ unitPriceCents: 5499, quantity: 1, deliveryFeeCents: 0, percentOff: 101 })).toThrow();
  });
  it("allows up to 99% off but never charges less than Stripe's €0.50 minimum", () => {
    expect(computeOrderTotals({ unitPriceCents: 5499, quantity: 1, deliveryFeeCents: 0, percentOff: 99 })).toMatchObject({ giftCardCreditCents: 0, giftWrapCents: 0, subtotalCents: 5499, discountCents: 5444, deliveryFeeCents: 0, totalCents: 55 });
    expect(computeOrderTotals({ unitPriceCents: 3999, quantity: 1, deliveryFeeCents: 0, percentOff: 99 }).totalCents).toBe(50);
    expect(computeOrderTotals({ unitPriceCents: 3999, quantity: 1, deliveryFeeCents: 500, percentOff: 99 }).totalCents).toBe(540);
  });
  it("makes the prints free at 100% off, charging only delivery", () => {
    expect(computeOrderTotals({ unitPriceCents: 5499, quantity: 1, deliveryFeeCents: 0, percentOff: 100 })).toMatchObject({ giftCardCreditCents: 0, giftWrapCents: 0, subtotalCents: 5499, discountCents: 5499, deliveryFeeCents: 0, totalCents: 0 });
    expect(computeOrderTotals({ unitPriceCents: 5499, quantity: 1, deliveryFeeCents: 500, percentOff: 100 }).totalCents).toBe(500);
    // A delivery fee under Stripe's minimum is still charged at the minimum
    expect(computeOrderTotals({ unitPriceCents: 5499, quantity: 1, deliveryFeeCents: 30, percentOff: 100 }).totalCents).toBe(50);
  });
  it("rejects invalid inputs", () => {
    expect(() => computeOrderTotals({ unitPriceCents: 39.5, quantity: 1, deliveryFeeCents: 0 })).toThrow();
    expect(() => computeOrderTotals({ unitPriceCents: 3900, quantity: 0, deliveryFeeCents: 0 })).toThrow();
    expect(() => computeOrderTotals({ unitPriceCents: 3900, quantity: 1, deliveryFeeCents: -1 })).toThrow();
  });
  it("estimates payment fees", () => {
    expect(estimatePaymentFee(3900, 1.5, 25)).toBe(84);
  });
  it("computes contribution margin including advertising", () => {
    const m = contributionMargin({ totalCents: 3900, aiCostCents: 6, productCostCents: 900, deliveryCostCents: 500, paymentFeeCents: 84, adCostCents: 1500 });
    expect(m.costsCents).toBe(2990);
    expect(m.marginCents).toBe(910);
    expect(m.marginPct).toBeCloseTo(0.2333, 3);
  });
  it("validates Finnish postal codes against the delivery area", () => {
    expect(postalCodeAllowed("40100", ["40"])).toBe(true);
    expect(postalCodeAllowed("40 100", ["40"])).toBe(true);
    expect(postalCodeAllowed("00100", ["40"])).toBe(false);
    expect(postalCodeAllowed("4010", ["40"])).toBe(false);
    expect(postalCodeAllowed("00100", [])).toBe(true);
  });
});
