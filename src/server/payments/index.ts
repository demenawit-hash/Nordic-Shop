import { getEnv } from "@/lib/env";
import { MockPaymentProvider } from "./mock";
import { StripePaymentProvider } from "./stripe";
import type { PaymentProvider } from "./types";

let instance: PaymentProvider | null = null;

export function getPayments(): PaymentProvider {
  if (!instance) instance = getEnv().PAYMENT_PROVIDER === "stripe" ? new StripePaymentProvider() : new MockPaymentProvider();
  return instance;
}

export function setPaymentsForTesting(p: PaymentProvider | null) {
  instance = p;
}

export { MockPaymentProvider };
export type * from "./types";
