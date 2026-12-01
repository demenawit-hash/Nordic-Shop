import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { buttonClasses } from "@/components/ui/button";
import { intlLocale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { getDb } from "@/server/db/client";
import { giftCards } from "@/server/db/schema";
import { verifyGiftCardViewToken } from "@/server/gift-cards/service";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("giftCardThanks"), robots: { index: false } };
}

/** After paying for a gift card. Shows where it goes, never the code (that goes by email). */
export default async function GiftCardThanks({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ gc?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const id = verifyGiftCardViewToken((await searchParams).gc);
  const card = id ? await (await getDb()).query.giftCards.findFirst({ where: eq(giftCards.id, id) }) : null;
  const paid = card && card.status !== "pending_payment" && card.status !== "cancelled";
  const date = card?.sendOn ? new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${card.sendOn}T12:00:00Z`)) : "";

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-xl px-4 py-20 text-center">
        <p aria-hidden className="text-5xl">
          🎁
        </p>
        <h1 className="mt-5 text-4xl leading-tight sm:text-5xl">{t("giftCard.thanks.title")}</h1>
        <p className="mt-5 text-lg leading-relaxed text-ink-soft">
          {!card
            ? t("giftCard.thanks.notFound")
            : !paid
              ? t("giftCard.thanks.pending")
              : card.delivery === "buyer_pdf"
                ? t("giftCard.thanks.bodyBuyer", { email: card.buyerEmail })
                : t("giftCard.thanks.bodyRecipient", { recipientEmail: card.recipientEmail ?? "", date, email: card.buyerEmail })}
        </p>
        <Link href="/" className={buttonClasses("secondary", "lg", "mt-10")}>
          {t("giftCard.thanks.back")}
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
