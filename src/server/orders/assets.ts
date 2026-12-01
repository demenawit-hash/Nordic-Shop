import { getEnv } from "@/lib/env";
import { signValue, verifySignedValue } from "@/server/security/signing";

const ORDER_ART = "order-art:";

/**
 * Public, unguessable URL of an order's artwork preview, for Stripe Checkout's
 * line item image (Stripe fetches it from its own servers, so it can't use a
 * session cookie). Served by /api/order-art; identifies the order, never a storage key.
 */
export function orderArtImageUrl(orderId: string): string {
  return `${getEnv().APP_URL.replace(/\/$/, "")}/api/order-art?t=${encodeURIComponent(signValue(`${ORDER_ART}${orderId}`))}`;
}

export function verifyOrderArtToken(token: string | null): string | null {
  const value = verifySignedValue(token);
  return value?.startsWith(ORDER_ART) ? value.slice(ORDER_ART.length) : null;
}
