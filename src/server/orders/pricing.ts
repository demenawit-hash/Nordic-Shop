/** Pure pricing & margin math (all amounts in integer cents). */

export type Totals = {
  subtotalCents: number;
  discountCents: number;
  /** Part of the subtotal paid by a gift card. */
  giftCardCreditCents: number;
  giftWrapCents: number;
  deliveryFeeCents: number;
  totalCents: number;
};

/** Highest discount a promo code may give; 100% makes the prints free (an order with a €0 total skips payment). */
export const MAX_PERCENT_OFF = 100;

/** Stripe can't charge less than €0.50, so a discount never leaves a total between €0 and this. */
export const MIN_CHARGE_CENTS = 50;

/**
 * `giftCardCoverCents`: the print price a gift card pays for (it never covers
 * more than the prints, nor delivery or wrapping). Promo codes and gift cards
 * aren't combined; the order service enforces that.
 */
export function computeOrderTotals(input: {
  unitPriceCents: number;
  quantity: number;
  deliveryFeeCents: number;
  percentOff?: number;
  giftCardCoverCents?: number;
  giftWrapCents?: number;
}): Totals {
  const { unitPriceCents, quantity, deliveryFeeCents, percentOff = 0, giftCardCoverCents = 0, giftWrapCents = 0 } = input;
  if (!Number.isInteger(unitPriceCents) || unitPriceCents < 0) throw new Error("invalid unit price");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) throw new Error("invalid quantity");
  if (!Number.isInteger(deliveryFeeCents) || deliveryFeeCents < 0) throw new Error("invalid delivery fee");
  if (!Number.isInteger(percentOff) || percentOff < 0 || percentOff > MAX_PERCENT_OFF) throw new Error("invalid discount");
  if (!Number.isInteger(giftCardCoverCents) || giftCardCoverCents < 0) throw new Error("invalid gift card value");
  if (!Number.isInteger(giftWrapCents) || giftWrapCents < 0) throw new Error("invalid gift wrap price");
  const subtotalCents = unitPriceCents * quantity;
  // The discount applies to the prints only, never to delivery.
  let discountCents = Math.min(Math.round((subtotalCents * percentOff) / 100), subtotalCents);
  let giftCardCreditCents = Math.min(giftCardCoverCents, subtotalCents - discountCents);
  const extras = deliveryFeeCents + giftWrapCents;
  const due = subtotalCents - discountCents - giftCardCreditCents + extras;
  // A total of exactly €0 is a free order; anything else must reach Stripe's minimum.
  if (due > 0 && due < MIN_CHARGE_CENTS) {
    const shortfall = MIN_CHARGE_CENTS - due;
    if (giftCardCreditCents > 0) giftCardCreditCents = Math.max(0, giftCardCreditCents - shortfall);
    else discountCents = Math.max(0, subtotalCents + extras - MIN_CHARGE_CENTS);
  }
  return {
    subtotalCents,
    discountCents,
    giftCardCreditCents,
    giftWrapCents,
    deliveryFeeCents,
    totalCents: subtotalCents - discountCents - giftCardCreditCents + extras,
  };
}

export function estimatePaymentFee(totalCents: number, percent: number, fixedCents: number) {
  return Math.round((totalCents * percent) / 100 + fixedCents);
}

export type MarginInput = {
  totalCents: number;
  aiCostCents: number;
  productCostCents: number;
  deliveryCostCents: number;
  paymentFeeCents: number;
  adCostCents?: number | null;
};

/** Revenue − AI − printing/packaging − delivery − payment − advertising. */
export function contributionMargin(m: MarginInput) {
  const costs = m.aiCostCents + m.productCostCents + m.deliveryCostCents + m.paymentFeeCents + (m.adCostCents ?? 0);
  const marginCents = Math.round(m.totalCents - costs);
  return { costsCents: Math.round(costs), marginCents, marginPct: m.totalCents > 0 ? marginCents / m.totalCents : 0 };
}

export function postalCodeAllowed(postalCode: string, prefixes: string[]) {
  const pc = postalCode.replace(/\s+/g, "");
  if (!/^\d{5}$/.test(pc)) return false;
  return prefixes.length === 0 || prefixes.some((p) => pc.startsWith(p));
}
