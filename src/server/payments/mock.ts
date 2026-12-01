import { randomUUID } from "node:crypto";
import type { CheckoutRequest, NormalizedPaymentEvent, PaymentProvider } from "./types";

/**
 * Local stand-in for Stripe Checkout. Sends the customer to /dev/checkout,
 * whose "Pay" button produces the same normalized event Stripe would.
 * Refused in production by env validation.
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock";

  async createCheckout(req: CheckoutRequest) {
    const sessionId = `mock_cs_${randomUUID()}`;
    const q = new URLSearchParams({ order: req.orderId, success: req.successUrl.replace("{CHECKOUT_SESSION_ID}", sessionId), cancel: req.cancelUrl });
    return { sessionId, url: `/dev/checkout/${sessionId}?${q.toString()}` };
  }

  async parseWebhook(): Promise<NormalizedPaymentEvent> {
    throw new Error("mock provider has no webhook endpoint; use /api/dev/mock-payment");
  }

  async expireCheckout() {}

  static event(input: { sessionId: string; orderId?: string | null; giftCardId?: string | null; outcome: "paid" | "failed" | "expired"; amountTotalCents: number; currency: string }): NormalizedPaymentEvent {
    return {
      provider: "mock",
      eventId: `mock_evt_${input.sessionId}_${input.outcome}`,
      type: input.outcome === "paid" ? "checkout_paid" : input.outcome === "failed" ? "payment_failed" : "checkout_expired",
      rawType: `mock.${input.outcome}`,
      orderId: input.orderId ?? null,
      giftCardId: input.giftCardId ?? null,
      sessionId: input.sessionId,
      paymentIntentId: input.outcome === "paid" ? `mock_pi_${input.sessionId}` : null,
      amountTotalCents: input.amountTotalCents,
      currency: input.currency,
    };
  }
}
