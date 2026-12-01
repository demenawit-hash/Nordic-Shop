import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { GiftCardForm } from "@/components/gift-card/gift-card-form";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Alert } from "@/components/ui/card";
import { christmasSeason, gifting, helsinkiDate } from "@/config/christmas";
import { getStorefront } from "@/server/catalog/queries";
import { giftCardOptions } from "@/server/gift-cards/service";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("giftCard") };
}

export default async function GiftCardPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ cancelled?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const { cancelled } = await searchParams;
  const [options, { characters }] = await Promise.all([giftCardOptions(), getStorefront()]);
  const festive = christmasSeason();
  const em = (c: React.ReactNode) => <em className="accent-word">{c}</em>;
  const today = helsinkiDate();
  const max = new Date(`${today}T12:00:00Z`);
  max.setUTCDate(max.getUTCDate() + gifting.maxScheduleDays);

  return (
    <>
      <SiteHeader />
      <main className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 size-[38rem] rounded-full bg-blush/70 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 pb-20 pt-8 sm:px-6 md:grid-cols-[1fr_1.1fr] md:gap-14 md:pt-14">
          <div>
            <p className="chip">
              <span aria-hidden>{festive ? "🎄" : "🎁"}</span>
              {t("giftCard.page.eyebrow")}
            </p>
            <h1 className="mt-5 text-[2.6rem] leading-[1.02] sm:text-6xl">{t.rich("giftCard.page.title", { em })}</h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-ink-soft">{t("giftCard.page.body", { count: characters.length })}</p>
            <ul className="mt-6 space-y-2.5 text-[15px] text-ink">
              {(["photo", "preview", "valid"] as const).map((k) => (
                <li key={k} className="flex gap-3">
                  <span aria-hidden className="mt-0.5 text-accent">
                    ✓
                  </span>
                  {t(`giftCard.page.points.${k}`, { months: gifting.giftCardValidityMonths })}
                </li>
              ))}
            </ul>
            <div className="relative mx-auto mt-10 max-w-md -rotate-2 overflow-hidden rounded-[1.75rem] bg-surface p-2.5 shadow-[var(--shadow-frame)] ring-1 ring-line max-md:hidden">
              <img src="/gift/card.png" alt={t("giftCard.pdf.title")} className="block w-full rounded-[1.3rem]" />
            </div>
          </div>
          <div>
            {cancelled === "1" && <Alert className="mb-5">{t("giftCard.page.cancelled")}</Alert>}
            <GiftCardForm
              options={options.map((v) => ({ sku: v.sku, size: v.sku.replace(/^PRINT-/, ""), priceCents: v.priceCents, currency: v.currency }))}
              defaultSku={options.find((v) => v.isDefault)?.sku ?? options[0]?.sku ?? ""}
              today={today}
              maxDate={max.toISOString().slice(0, 10)}
              messageMax={gifting.messageMaxLength}
              validityMonths={gifting.giftCardValidityMonths}
            />
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
