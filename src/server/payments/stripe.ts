import Stripe from "stripe";
import { getEnv } from "@/lib/env";
import type { CheckoutRequest, NormalizedPaymentEvent, PaymentProvider } from "./types";

export class StripePaymentProvider implements PaymentProvider {
  readonly name = "stripe";
  private stripe: Stripe;

  constructor() {
    this.stripe = new Stripe(getEnv().STRIPE_SECRET_KEY!, { maxNetworkRetries: 2, timeout: 20_000 });
  }

  async createCheckout(req: CheckoutRequest) {
    const gift = req.kind === "gift_card";
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: "payment",
        client_reference_id: req.orderId,
        customer_email: req.customerEmail,
        line_items: req.lineItems.map((li) => ({
          quantity: li.quantity,
          price_data: {
            currency: req.currency.toLowerCase(),
            unit_amount: li.unitAmountCents,
            product_data: { name: li.name, ...(li.description ? { description: li.description } : {}), ...(li.images?.length ? { images: li.images } : {}) },
          },
        })),
        metadata: gift ? { gift_card_id: req.orderId } : { order_id: req.orderId, order_number: String(req.orderNumber) },
        payment_intent_data: { metadata: gift ? { gift_card_id: req.orderId } : { order_id: req.orderId } },
        success_url: req.successUrl,
        cancel_url: req.cancelUrl,
        // Stripe minimum is 30 minutes.
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
        locale: (req.locale as Stripe.Checkout.SessionCreateParams.Locale | undefined) ?? "auto",
      },
      // Refreshing/double-clicking can never create two sessions for one order.
      { idempotencyKey: `${gift ? "giftcard" : "checkout"}_${req.orderId}` },
    );
    if (!session.url) throw new Error("Stripe returned no checkout URL");
    return { sessionId: session.id, url: session.url };
  }

  async parseWebhook(rawBody: string, headers: Headers): Promise<NormalizedPaymentEvent> {
    const sig = headers.get("stripe-signature");
    if (!sig) throw new Error("missing stripe-signature header");
    const event = this.stripe.webhooks.constructEvent(rawBody, sig, getEnv().STRIPE_WEBHOOK_SECRET!);
    const base = { provider: this.name, eventId: event.id, rawType: event.type };

    if (event.type.startsWith("checkout.session.")) {
      const s = event.data.object as Stripe.Checkout.Session;
      const giftCardId = s.metadata?.gift_card_id ?? null;
      const common = {
        ...base,
        giftCardId,
        orderId: giftCardId ? null : (s.metadata?.order_id ?? s.client_reference_id ?? null),
        sessionId: s.id,
        paymentIntentId: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
        amountTotalCents: s.amount_total ?? null,
        currency: s.currency ? s.currency.toUpperCase() : null,
      };
      switch (event.type) {
        case "checkout.session.completed":
          return { ...common, type: s.payment_status === "paid" || s.payment_status === "no_payment_required" ? "checkout_paid" : "checkout_awaiting_payment" };
        case "checkout.session.async_payment_succeeded":
          return { ...common, type: "checkout_paid" };
        case "checkout.session.async_payment_failed":
          return { ...common, type: "payment_failed" };
        case "checkout.session.expired":
          return { ...common, type: "checkout_expired" };
      }
    }
    return { ...base, type: "ignored", orderId: null, giftCardId: null, sessionId: null, paymentIntentId: null, amountTotalCents: null, currency: null };
  }

  async expireCheckout(sessionId: string) {
    try {
      await this.stripe.checkout.sessions.expire(sessionId);
    } catch {
      // Already completed or expired: nothing to close.
    }
  }
}
