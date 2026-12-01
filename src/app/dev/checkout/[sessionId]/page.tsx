import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { MockCheckoutButtons } from "@/components/order/mock-checkout";
import { getEnv } from "@/lib/env";
import { formatPrice } from "@/lib/utils";
import { getDb } from "@/server/db/client";
import { giftCards, orders } from "@/server/db/schema";

export const dynamic = "force-dynamic";

/** Demo-mode stand-in for Stripe Checkout. 404 unless PAYMENT_PROVIDER=mock. */
export default async function MockCheckout({ params, searchParams }: { params: Promise<{ sessionId: string }>; searchParams: Promise<{ success?: string; cancel?: string }> }) {
  const env = getEnv();
  if (env.PAYMENT_PROVIDER !== "mock" || env.APP_ENV === "production") notFound();
  const { sessionId } = await params;
  const { success, cancel } = await searchParams;
  const db = await getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.checkoutSessionId, sessionId) });
  const card = order ? null : await db.query.giftCards.findFirst({ where: eq(giftCards.checkoutSessionId, sessionId) });
  if (!order && !card) notFound();
  const label = order ? `Order #${order.orderNumber}` : `Gift card for ${card!.recipientName} (${card!.variantSku})`;
  const amount = order ? formatPrice(order.totalCents, order.currency) : formatPrice(card!.priceCents, card!.currency);
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <p className="rounded-full bg-gold/20 px-3 py-1 text-center text-xs font-semibold uppercase tracking-wider text-gold-ink">Test mode · no real payment</p>
      <h1 className="mt-6 text-3xl">Checkout</h1>
      <p className="mt-2 text-ink-soft">{label}</p>
      <p className="mt-6 font-serif text-4xl">{amount}</p>
      <MockCheckoutButtons sessionId={sessionId} successUrl={success ?? "/"} cancelUrl={cancel ?? "/"} />
    </main>
  );
}
