import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrderForm } from "@/components/order/order-form";
import { SiteHeader } from "@/components/site-chrome";
import { buttonClasses } from "@/components/ui/button";
import { gifting } from "@/config/christmas";
import { characterName, deliveryDescription, deliveryName, productName, variantName } from "@/i18n/catalog";
import { Link } from "@/i18n/navigation";
import { getCheckoutContext } from "@/server/orders/service";
import { getSessionProfileId } from "@/server/session/customer";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("order"), robots: { index: false } };
}

export default async function OrderPage({ params, searchParams }: { params: Promise<{ locale: string; artworkId: string }>; searchParams: Promise<{ t?: string; cancelled?: string }> }) {
  const { locale, artworkId } = await params;
  setRequestLocale(locale);
  const tr = await getTranslations();
  const { t, cancelled } = await searchParams;
  const ctx = /^[0-9a-f-]{36}$/i.test(artworkId) ? await getCheckoutContext(artworkId, { profileId: await getSessionProfileId(), token: t ?? null }) : null;

  if (!ctx) {
    return (
      <>
        <SiteHeader minimal />
        <main className="mx-auto max-w-md px-4 py-20 text-center">
          <h1 className="text-3xl">{tr("order.unavailableTitle")}</h1>
          <p className="mt-3 text-ink-soft">{tr("order.unavailableBody")}</p>
          <Link href="/create" className={buttonClasses("primary", "lg", "mt-8")}>
            {tr("order.createPortrait")}
          </Link>
        </main>
      </>
    );
  }

  const previewUrl = await getStorage().signedUrl(ctx.output.previewKey!, 3600);
  return (
    <>
      <SiteHeader minimal />
      <main className="mx-auto max-w-4xl px-4 pb-24 pt-6 sm:px-6 sm:pt-10">
        <OrderForm
          artworkId={artworkId}
          token={t ?? null}
          cancelled={cancelled === "1"}
          previewUrl={previewUrl}
          characterName={characterName(tr, ctx.artwork.character.slug, ctx.artwork.character.name)}
          petName={ctx.artwork.pet.name}
          product={{ name: productName(tr, ctx.variant.product.slug, ctx.variant.product.name), currency: ctx.variant.currency }}
          variants={ctx.variants.map((v) => ({ sku: v.sku, name: variantName(tr, v.sku, v.name), priceCents: v.priceCents }))}
          defaultSku={ctx.variant.sku}
          giftWrapPriceCents={gifting.giftWrapPriceCents}
          giftMessageMax={gifting.messageMaxLength}
          methods={ctx.methods.map((m) => ({
            code: m.code,
            name: deliveryName(tr, m.code, m.name),
            description: deliveryDescription(tr, m.code, m.description),
            feeCents: m.feeCents,
            requiresAddress: m.requiresAddress,
          }))}
        />
      </main>
    </>
  );
}
