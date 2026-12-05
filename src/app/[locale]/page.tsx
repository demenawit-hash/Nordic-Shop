import { and, desc, eq, ne } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { TrackOnMount } from "@/components/analytics-provider";
import { RoomScene } from "@/components/artwork/artwork-showcase";
import { HeroSlideshow } from "@/components/hero-slideshow";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { StylesGrid } from "@/components/styles-grid";
import { buttonClasses } from "@/components/ui/button";
import { characterSamples } from "@/config/character-samples";
import { beforeOrderDeadline, christmasSeason, formatDeadline, gifting } from "@/config/christmas";
import { examples, heroSlideshow, site } from "@/config/site";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { characterName, characterTagline, productDescription, productName, variantName } from "@/i18n/catalog";
import { Link } from "@/i18n/navigation";
import { getEnv } from "@/lib/env";
import { getStorefront } from "@/server/catalog/queries";
import { getDb } from "@/server/db/client";
import { artworks } from "@/server/db/schema";
import { getSessionProfileId } from "@/server/session/customer";

export const dynamic = "force-dynamic";

const STEPS = ["upload", "character", "wall", "order"] as const;
const FAQS = ["likeness", "photo", "pay", "delivery", "privacy", "giftCards", "giftCardValidity"] as const;
/** Shown only in the Christmas season (config/christmas.ts). */
const CHRISTMAS_FAQS = ["christmasDelivery", "missedDeadline"] as const;
const PRINT_FEATURES = ["size", "paper", "checked", "delivery"] as const;
const TRUST = ["freePreview", "minute", "styles", "paper", "checked", "delivery", "payment"] as const;
const ROMAN = ["i", "ii", "iii", "iv"];

/**
 * Storefront data and the Christmas switches change at most once a day, so the
 * homepage reads them from the data cache instead of the database on every visit.
 */
const getHomeData = unstable_cache(
  async () => {
    const storefront = await getStorefront();
    return { ...storefront, season: christmasSeason(), beforeDeadline: beforeOrderDeadline() };
  },
  ["home-data"],
  { revalidate: 86400 },
);

/** Returning guests get a way back to their creations. */
async function latestCreationHref(): Promise<string | null> {
  const profileId = await getSessionProfileId();
  if (!profileId) return null;
  try {
    const db = await getDb();
    const latest = await db.query.artworks.findFirst({
      where: and(eq(artworks.profileId, profileId), ne(artworks.status, "failed")),
      orderBy: desc(artworks.createdAt),
      columns: { id: true },
    });
    return latest ? `/artwork/${latest.id}#creations` : null;
  } catch {
    return null;
  }
}

/** Section heading with the reference's eyebrow → big serif title → body rhythm. */
function SectionHead({ eyebrow, title, body, className }: { eyebrow?: string; title: React.ReactNode; body?: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      {eyebrow && <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-accent">{eyebrow}</p>}
      <h2 className="text-[2.3rem] leading-[1.05] sm:text-5xl lg:text-[3.4rem]">{title}</h2>
      {body && <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-soft">{body}</p>}
    </div>
  );
}

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const [{ characters, product, season, beforeDeadline }, creationsHref] = await Promise.all([getHomeData(), latestCreationHref()]);
  const em = (chunks: React.ReactNode) => <em className="accent-word">{chunks}</em>;
  const u = (chunks: React.ReactNode) => <span className="underline-swash">{chunks}</span>;
  const styles = characters.map((c) => ({ ...c, name: characterName(t, c.slug, c.name), tagline: characterTagline(t, c.slug, c.tagline) }));
  const slides = heroSlideshow.flatMap((slug) => {
    const c = characters.find((x) => x.slug === slug);
    const src = c?.cardImage ?? characterSamples[slug];
    if (!src) return [];
    const title = characterName(t, slug, c?.name ?? "");
    return [{ src, title, tagline: characterTagline(t, slug, c?.tagline ?? ""), dotLabel: t("home.showSlide", { title }) }];
  });
  // Sample portraits for the "how it works" and prints sections.
  const sample = (slug: string) => styles.find((c) => c.slug === slug && c.cardImage)?.cardImage ?? characterSamples[slug];
  const howImage = sample("ermine-king");
  const roomImages = [sample("lady-in-green"), sample("professor")];
  const supportEmail = getEnv().SUPPORT_EMAIL;
  const deadline = formatDeadline(locale);
  const faqs = [...FAQS, ...(season ? CHRISTMAS_FAQS : [])];

  return (
    <>
      <TrackOnMount event="landing_view" />
      <SiteHeader creationsHref={creationsHref} />
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 size-[38rem] rounded-full bg-blush/70 blur-3xl" />
          <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-16 pt-8 sm:px-6 md:grid-cols-[1.05fr_1fr] md:gap-14 md:pb-20 md:pt-16 lg:gap-20">
            <div>
              <p className="chip">
                <span aria-hidden className="text-gold">
                  ★
                </span>
                {t("home.heroChip")}
              </p>
              <h1 className="mt-5 text-[2.6rem] leading-[0.98] min-[400px]:text-[3.1rem] md:mt-6 sm:text-7xl lg:text-[5.6rem]">{t.rich("home.heroTitle", { br: () => <br />, em })}</h1>
              <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-soft sm:text-xl">{t("home.heroBody")}</p>
              <div className="mt-9 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-7">
                <Link href="/create" className={buttonClasses("primary", "lg", "w-full sm:w-auto")}>
                  {t("home.cta")}
                  <span aria-hidden>→</span>
                </Link>
                <Link href={{ pathname: "/", hash: "styles" }} className="text-center font-semibold text-ink underline decoration-accent decoration-2 underline-offset-[6px] hover:text-accent sm:text-left">
                  {t("home.seeAllStyles", { count: characters.length })}
                </Link>
              </div>
              <ul className="mt-9 flex flex-wrap gap-2.5 text-sm text-ink-soft">
                <li className="chip font-normal">{t("home.heroFacts.noAccount")}</li>
              </ul>
            </div>

            <HeroSlideshow
              slides={slides}
              label={t("home.slideshowLabel")}
              badges={{ preview: t("home.badges.preview"), seal: t("home.badges.seal") }}
              className="order-first mx-auto w-full max-w-[21rem] sm:max-w-md md:order-none md:max-w-[34rem]"
            />
          </div>
        </section>

        {/* Trust strip */}
        <section aria-label={t("home.trustLabel")} className="border-y border-line/70 bg-surface/60 py-4">
          <div className="marquee overflow-hidden">
            <ul className="marquee__track">
              {[0, 1].map((copy) =>
                TRUST.map((k) => (
                  <li key={`${copy}-${k}`} aria-hidden={copy === 1} className="flex shrink-0 items-center gap-3 px-6 text-[15px] font-medium text-ink">
                    <span aria-hidden className="text-accent">
                      ✦
                    </span>
                    {t(`home.trust.${k}`, { count: characters.length, city: site.city })}
                  </li>
                )),
              )}
            </ul>
          </div>
        </section>

        {/* Christmas gift section (season only) */}
        {season && (
          <section id="gift" className="mx-auto max-w-7xl px-4 pt-16 sm:px-6">
            <div className="relative grid items-center gap-8 overflow-hidden rounded-[2.5rem] bg-blush/80 p-6 ring-1 ring-line sm:p-10 md:grid-cols-[1.1fr_1fr] lg:gap-14 lg:p-14">
              <div aria-hidden className="pointer-events-none absolute -left-24 -top-24 size-72 rounded-full bg-accent/15 blur-3xl" />
              <div className="relative">
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-accent">
                  <span aria-hidden>🎄 </span>
                  {t("home.gift.eyebrow")}
                </p>
                <h2 className="text-[2.3rem] leading-[1.05] sm:text-5xl">{t.rich("home.gift.title", { em })}</h2>
                <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-soft">{t("home.gift.body")}</p>
                <p className="mt-4 max-w-xl font-medium text-ink">{t("home.gift.noPhoto")}</p>
                {beforeDeadline && (
                  <p className="chip mt-5">
                    <span aria-hidden className="text-accent">
                      ✦
                    </span>
                    {t("home.gift.deadline", { date: deadline })}
                  </p>
                )}
                <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                  <Link href="/create" className={buttonClasses("primary", "lg", "w-full sm:w-auto")}>
                    {t("home.gift.ctaCreate")}
                  </Link>
                  <Link href="/gift-card" className={buttonClasses("secondary", "lg", "w-full sm:w-auto")}>
                    <span aria-hidden>🎁</span> {t("home.gift.ctaGiftCard")}
                  </Link>
                </div>
              </div>
              <Link href="/gift-card" className="relative block rotate-2 overflow-hidden rounded-[1.75rem] bg-surface p-2.5 shadow-[var(--shadow-frame)] ring-1 ring-line transition-transform hover:rotate-0">
                <img src="/gift/card.png" alt={t("home.gift.ctaGiftCard")} loading="lazy" className="block w-full rounded-[1.3rem]" />
              </Link>
            </div>
          </section>
        )}

        {/* Story */}
        <section className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-24 sm:px-6 md:grid-cols-2 lg:gap-20">
          <div className="relative">
            <div className="overflow-hidden rounded-[2rem] shadow-[var(--shadow-frame)] ring-1 ring-line">
              {roomImages[0] && <RoomScene imageUrl={roomImages[0]} alt={styles.find((c) => c.slug === "lady-in-green")?.name ?? ""} />}
            </div>
            <span className="chip absolute bottom-5 left-5">{t("home.story.caption")}</span>
          </div>
          <div>
            <h2 className="text-[2.3rem] leading-[1.06] sm:text-5xl lg:text-[3.4rem]">{t.rich("home.story.title", { em })}</h2>
            <p className="mt-6 text-lg leading-relaxed text-ink-soft">{t("home.story.body")}</p>
            <p className="chip mt-7">
              <span aria-hidden className="text-accent">
                ✎
              </span>
              {t("home.story.chip")}
            </p>
          </div>
        </section>

        {/* Styles */}
        <section id="styles" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <SectionHead title={t.rich("home.styles.title", { u })} body={t("home.styles.body", { count: characters.length })} />
          <StylesGrid characters={styles} />
        </section>

        {/* Promise band */}
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <div className="relative overflow-hidden rounded-[2.5rem] bg-band px-6 py-16 text-center text-on-band sm:px-12 sm:py-20">
            <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 size-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/25 blur-3xl" />
            <p className="relative font-serif text-[3.4rem] font-semibold leading-none text-brand-cat sm:text-8xl">{t("home.promise.big")}</p>
            <p className="relative mx-auto mt-5 max-w-2xl font-serif text-2xl leading-snug sm:text-3xl">{t.rich("home.promise.title", { em: (c) => <em className="italic text-gold">{c}</em> })}</p>
            <ul className="relative mt-8 flex flex-wrap justify-center gap-2.5 text-sm">
              {(["free", "minute", "pay"] as const).map((k) => (
                <li key={k} className="rounded-full bg-on-band/10 px-4 py-2 ring-1 ring-on-band/15">
                  {t(`home.promise.points.${k}`)}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 md:grid-cols-2 lg:gap-20">
          <div className="relative order-2 md:order-1">
            <div className="relative overflow-hidden rounded-[2rem] bg-surface p-3 shadow-[var(--shadow-frame)] ring-1 ring-line">
              {howImage && <img src={howImage} alt={styles.find((c) => c.slug === "ermine-king")?.name ?? ""} loading="lazy" className="aspect-[4/5] w-full rounded-[1.4rem] object-cover" />}
              <span className="absolute right-6 top-6 rounded-full bg-accent px-3.5 py-1.5 text-xs font-bold text-on-accent shadow">{t("home.how.portraitTag")}</span>
            </div>
          </div>
          <div className="order-1 md:order-2">
            <SectionHead eyebrow={t("home.howItWorks")} title={t.rich("home.how.title", { em })} body={t("home.how.body")} />
            <ol className="mt-9 space-y-6">
              {STEPS.map((s, i) => (
                <li key={s} className="flex gap-4">
                  <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-blush font-serif text-lg font-semibold italic text-highlight">
                    {ROMAN[i]}
                  </span>
                  <div>
                    <h3 className="text-xl font-semibold">{t(`home.steps.${s}.title`)}</h3>
                    <p className="mt-1 leading-relaxed text-ink-soft">{t(`home.steps.${s}.body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
            <Link href="/create" className={buttonClasses("primary", "lg", "mt-10 w-full sm:w-auto")}>
              {t("home.cta")}
            </Link>
          </div>
        </section>

        {/* Before / after — shown once real examples are added in config/site.ts */}
        {examples.length > 0 && (
          <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
            <SectionHead title={t.rich("home.examples.title", { em })} body={t("home.examples.body")} />
            <ul className="mt-10 grid gap-6 md:grid-cols-2">
              {examples.map((ex) => (
                <li key={ex.after} className="grid grid-cols-2 gap-2 rounded-[2rem] bg-surface p-3 shadow-[var(--shadow-card)] ring-1 ring-line">
                  {[
                    { src: ex.before, tag: t("home.how.photoTag") },
                    { src: ex.after, tag: t("home.how.portraitTag") },
                  ].map((img, i) => (
                    <div key={img.src} className="relative">
                      <img src={img.src} alt={t("home.exampleAlt", { pet: ex.petName, character: ex.character })} loading="lazy" className="aspect-[4/5] w-full rounded-[1.4rem] object-cover" />
                      <span className={`absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-bold shadow ${i ? "bg-accent text-on-accent" : "bg-surface text-ink"}`}>{img.tag}</span>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Prints */}
        <section id="prints" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <SectionHead
            eyebrow={productName(t, product.slug, product.name)}
            title={t.rich("home.prints.title", { em })}
            body={productDescription(t, product.slug, product.description)}
          />
          <div className="mt-10 grid gap-5 md:grid-cols-[1fr_1fr_0.9fr]">
            {product.variants.map((v, i) => (
              <article key={v.sku} className="overflow-hidden rounded-[1.75rem] bg-surface shadow-[var(--shadow-card)] ring-1 ring-line/70">
                {roomImages[i] ? <RoomScene imageUrl={roomImages[i]!} alt={variantName(t, v.sku, v.name)} frame={i ? "black" : "oak"} /> : <div className="aspect-square bg-paper-deep" />}
                <div className="p-5">
                  <h3 className="text-xl font-semibold">{variantName(t, v.sku, v.name)}</h3>
                  <p className="mt-1 text-sm text-ink-soft">{t(`home.prints.sizes.${v.sku === "PRINT-A3" ? "large" : "small"}`)}</p>
                </div>
              </article>
            ))}
            <div className="flex flex-col justify-between rounded-[1.75rem] bg-blush/70 p-6 ring-1 ring-line/70">
              <ul className="space-y-3.5 text-[15px] text-ink">
                {PRINT_FEATURES.map((f) => (
                  <li key={f} className="flex gap-3">
                    <span aria-hidden className="mt-0.5 text-accent">
                      ✓
                    </span>
                    {t(`home.printFeatures.${f}`, { city: site.city })}
                  </li>
                ))}
              </ul>
              <p className="mt-6 text-xs text-muted">{t("frame.caption")}</p>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <div>
            <SectionHead title={t.rich("home.faqTitle", { em })} body={t("home.faqBody")} />
            <a href={`mailto:${supportEmail}`} className={buttonClasses("secondary", "md", "mt-7")}>
              {t("home.faqContact")}
            </a>
          </div>
          <div className="space-y-3">
            {faqs.map((f) => (
              <details key={f} className="group rounded-[1.4rem] bg-surface px-6 py-5 shadow-[var(--shadow-card)] ring-1 ring-line/70 open:ring-accent/30">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold [&::-webkit-details-marker]:hidden">
                  {t(`home.faq.${f}.q`)}
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-blush text-xl text-highlight transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-3 leading-relaxed text-ink-soft">{t(`home.faq.${f}.a`, { city: site.city, months: gifting.giftCardValidityMonths, date: deadline })}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6">
          <div className="relative overflow-hidden rounded-[2.5rem] bg-accent px-6 py-16 text-center text-on-accent sm:px-12 sm:py-20">
            <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-24 size-[26rem] rounded-full bg-white/15 blur-3xl" />
            <h2 className="relative mx-auto max-w-3xl text-[2.5rem] leading-[1.04] sm:text-6xl">{t.rich("home.ctaTitle", { em: (c) => <em className="italic">{c}</em> })}</h2>
            <p className="relative mx-auto mt-4 max-w-xl text-lg text-on-accent/85">{t("home.ctaBody")}</p>
            <Link
              href="/create"
              className="relative mt-9 inline-flex h-14 items-center justify-center gap-2 rounded-full bg-white px-8 text-base font-bold text-[#1c1417] shadow-[0_4px_0_0_rgba(0,0,0,0.25)] transition hover:-translate-y-px active:translate-y-[3px] active:shadow-none"
            >
              {t("home.cta")}
              <span aria-hidden>→</span>
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
