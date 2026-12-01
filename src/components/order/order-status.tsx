"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { FramedArtwork } from "@/components/artwork/framed-artwork";
import { buttonClasses } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { intlLocale } from "@/i18n/routing";
import { trackClient } from "@/lib/client/analytics";
import { formatPrice } from "@/lib/utils";

type Order = { id: string; orderNumber: number; status: string; paymentStatus: string; totalCents: number; currency: string; deliveryMethodCode: string; customerEmail: string; imageUrl: string | null };

/** How long the thank-you page stays before returning to the home page. */
const REDIRECT_AFTER_MS = 3000;

/**
 * The redirect from Stripe is NOT proof of payment; this page waits for the
 * webhook-confirmed status.
 */
export function OrderStatusView({ orderId }: { orderId: string }) {
  const t = useTranslations("orderStatus");
  const locale = useLocale();
  const [order, setOrder] = useState<Order | null>(null);
  const [missing, setMissing] = useState(false);
  const [tries, setTries] = useState(0);
  const router = useRouter();
  const paid = order?.paymentStatus === "paid";

  useEffect(() => {
    let stop = false;
    let n = 0;
    const tick = async () => {
      n++;
      setTries(n);
      const res = await fetch(`/api/orders/${orderId}`, { cache: "no-store" }).catch(() => null);
      if (res?.status === 404) {
        setMissing(true);
        return;
      }
      const json = res?.ok ? ((await res.json()) as Order) : null;
      if (json && !stop) setOrder(json);
      if (json && json.paymentStatus === "paid") {
        trackClient("purchase_completed_view", { order_number: json.orderNumber });
        return;
      }
      if (!stop && n < 60) setTimeout(tick, n < 10 ? 1500 : 4000);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [orderId]);

  useEffect(() => {
    if (!paid) return;
    const timer = setTimeout(() => router.push("/"), REDIRECT_AFTER_MS);
    return () => clearTimeout(timer);
  }, [paid, router]);

  if (missing) return <p className="text-ink-soft">{t("missing")}</p>;

  if (!order || order.paymentStatus !== "paid") {
    if (order?.status === "cancelled") {
      return (
        <div>
          <h1 className="text-3xl">{t("failedTitle")}</h1>
          <p className="mt-3 text-ink-soft">{t("failedBody")}</p>
        </div>
      );
    }
    return (
      <div aria-live="polite">
        <span className="mx-auto block size-10 animate-spin rounded-full border-4 border-line border-t-ink" aria-hidden />
        <h1 className="mt-6 text-3xl">{t("processing")}</h1>
        <p className="mt-3 text-ink-soft">{tries > 20 ? t("slow") : t("moment")}</p>
      </div>
    );
  }

  return (
    <div>
      <p className="font-serif text-5xl text-gold" aria-hidden>
        ✦
      </p>
      <h1 className="mt-4 text-5xl">{t("thanks")}</h1>
      <p className="mt-2 text-lg">{t("orderNumber", { number: order.orderNumber })}</p>
      {order.imageUrl && <FramedArtwork imageUrl={order.imageUrl} alt={t("yourPortrait")} frame="oak" className="mx-auto mt-8 w-56" />}
      <p className="mt-8 text-ink-soft">{t.rich("confirmation", { email: order.customerEmail, strong: (chunks) => <strong>{chunks}</strong> })}</p>
      <div className="mt-8 rounded-2xl border border-line bg-surface/70 p-5 text-left text-sm">
        <div className="flex justify-between">
          <span>{t("status")}</span>
          <span className="font-medium">{t.has(`statuses.${order.status}`) ? t(`statuses.${order.status}`) : order.status}</span>
        </div>
        <div className="mt-2 flex justify-between">
          <span>{t("totalPaid")}</span>
          <span className="font-medium">{formatPrice(order.totalCents, order.currency, intlLocale(locale))}</span>
        </div>
        <div className="mt-2 flex justify-between">
          <span>{t("delivery")}</span>
          <span className="font-medium">{order.deliveryMethodCode === "pickup" ? t("pickup") : t("localDelivery")}</span>
        </div>
      </div>
      <Link href="/create" className={buttonClasses("secondary", "md", "mt-8")}>
        {t("createAnother")}
      </Link>
      <p className="mt-4 text-xs text-muted" aria-live="polite">
        {t("redirecting")}
      </p>
    </div>
  );
}
