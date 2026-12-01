import { useTranslations } from "next-intl";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { site } from "@/config/site";
import { getEnv } from "@/lib/env";

/** A legal page built from `legal.<doc>` messages: a title, an intro and the listed sections in order. */
export function LegalPage({ doc, sections }: { doc: "terms" | "privacy"; sections: readonly string[] }) {
  const t = useTranslations("legal");
  const values = { name: site.name, city: site.city, businessId: site.businessId, legalName: site.legalName, email: getEnv().SUPPORT_EMAIL };
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <p className="mb-6 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-gold-ink">{t("draft")}</p>
        <h1 className="text-4xl">{t(`${doc}.title`)}</h1>
        <div className="mt-8 space-y-5 leading-relaxed text-ink-soft [&_h2]:mt-8 [&_h2]:text-2xl [&_h2]:text-ink">
          <p>{t(`${doc}.intro`, values)}</p>
          {sections.map((s) => (
            <section key={s} className="space-y-5">
              <h2>{t(`${doc}.sections.${s}.title`)}</h2>
              <p>{t(`${doc}.sections.${s}.body`, values)}</p>
            </section>
          ))}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
