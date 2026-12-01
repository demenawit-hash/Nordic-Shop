export type CheckoutRequest = {
  /** "order" (a print order, the default) or "gift_card"; `orderId` is then the gift card's id. */
  kind?: "order" | "gift_card";
  orderId: string;
  orderNumber: number;
  currency: string;
  customerEmail: string;
  /** `images`: public URLs Stripe Checkout shows next to the item. */
  lineItems: { name: string; description?: string; unitAmountCents: number; quantity: number; images?: string[] }[];
  successUrl: string;
  cancelUrl: string;
  /** Checkout page language ("en", "fi"); display only. */
  locale?: string;
};

export type NormalizedPaymentEvent = {
  provider: string;
  eventId: string;
  type: "checkout_paid" | "checkout_awaiting_payment" | "payment_failed" | "checkout_expired" | "ignored";
  rawType: string;
  orderId: string | null;
  /** Set (and orderId null) when the payment is for a gift card. */
  giftCardId: string | null;
  sessionId: string | null;
  paymentIntentId: string | null;
  amountTotalCents: number | null;
  currency: string | null;
};

export interface PaymentProvider {
  readonly name: string;
  createCheckout(req: CheckoutRequest): Promise<{ sessionId: string; url: string }>;
  /** Verifies the signature and normalizes the event. Throws on invalid signature. */
  parseWebhook(rawBody: string, headers: Headers): Promise<NormalizedPaymentEvent>;
  /** Closes an unpaid checkout so it can't be paid any more (best effort). */
  expireCheckout(sessionId: string): Promise<void>;
}
