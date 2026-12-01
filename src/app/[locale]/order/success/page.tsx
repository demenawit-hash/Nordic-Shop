import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrderStatusView } from "@/components/order/order-status";
import { SiteHeader } from "@/components/site-chrome";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("thankYou"), robots: { index: false } };
}

export default async function SuccessPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ order?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("orderStatus");
  const { order } = await searchParams;
  return (
    <>
      <SiteHeader minimal />
      <main className="mx-auto max-w-md px-4 py-16 text-center">{order ? <OrderStatusView orderId={order} /> : <p>{t("missingRef")}</p>}</main>
    </>
  );
}
