import { useLocale, useTranslations } from "next-intl";
import { LanguageSwitcher } from "@/components/language-switcher";
import { MobileMenu } from "@/components/mobile-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonClasses } from "@/components/ui/button";
import { beforeOrderDeadline, christmasSeason, formatDeadline } from "@/config/christmas";
import { site } from "@/config/site";
import { Link } from "@/i18n/navigation";
import { getEnv } from "@/lib/env";

/** Sections of the landing page, linked from the header and footer. */
export const HOME_SECTIONS = ["styles", "how", "prints", "faq"] as const;

/**
 * The top bar. In the Christmas season it shows the order deadline, and after
 * the deadline it promotes gift cards instead (config/christmas.ts).
 */
function AnnouncementBar() {
  const t = useTranslations("nav");
  const locale = useLocale();
  const b = (c: React.ReactNode) => <strong className="font-semibold">{c}</strong>;
  const now = new Date();
  const season = christmasSeason(now);
  const beforeDeadline = beforeOrderDeadline(now);
  return (
    <div className="bg-band text-on-band">
      <p className="mx-auto max-w-7xl px-4 py-2 text-center text-[13px] sm:text-sm">
        <span aria-hidden className="mr-2 text-gold">
          ✦
        </span>
        {!season ? (
          t.rich("announcement", { b, city: site.city })
        ) : beforeDeadline ? (
          t.rich("christmas.beforeDeadline", { b, date: formatDeadline(locale) })
        ) : (
          <>
            {t.rich("christmas.afterDeadline", { b })}{" "}
            <Link href="/gift-card" className="ml-1 font-semibold text-gold underline underline-offset-2 hover:text-on-band">
              {t("christmas.afterDeadlineLink")} →
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

export function SiteHeader({ minimal = false, creationsHref }: { minimal?: boolean; creationsHref?: string | null }) {
  const t = useTranslations("nav");
  const links = [
    ...HOME_SECTIONS.map((s) => ({ href: { pathname: "/" as const, hash: s }, label: t(`sections.${s}`) })),
    { href: "/gift-card", label: t("giftCard") },
  ];
  return (
    <>
      {!minimal && <AnnouncementBar />}
      <header className="sticky top-0 z-30 border-b border-line/50 bg-paper/85 backdrop-blur-md supports-[backdrop-filter]:bg-paper/75">
        <div className={`mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 ${minimal ? "h-16" : "h-[4.5rem]"}`}>
          <Link href="/" aria-label={site.name} className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <BrandMark />
            <span aria-hidden className="whitespace-nowrap font-serif text-[19px] font-semibold tracking-tight max-[359px]:hidden sm:text-[22px]">
              <span className="text-brand-dog">Nordic</span> <span className="accent-word !text-brand-cat">Shop</span>
            </span>
          </Link>

          {!minimal && (
            <nav aria-label={t("mainNav")} className="hidden items-center gap-1 lg:flex">
              {links.map((l) => (
                <Link key={typeof l.href === "string" ? l.href : l.href.hash} href={l.href} className="rounded-full px-3.5 py-2 text-[15px] font-medium text-ink-soft transition hover:bg-blush/60 hover:text-ink">
                  {l.label}
                </Link>
              ))}
              {creationsHref && (
                <Link href={creationsHref} className="rounded-full px-3.5 py-2 text-[15px] font-medium text-ink-soft transition hover:bg-blush/60 hover:text-ink">
                  {t("myCreations")}
                </Link>
              )}
            </nav>
          )}

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle className={minimal ? undefined : "max-sm:hidden"} />
            <LanguageSwitcher className={minimal ? undefined : "max-sm:hidden"} />
            {!minimal && (
              <>
                <Link href="/create" className={buttonClasses("primary", "md", "h-10 px-4 text-sm sm:h-11 sm:px-6 sm:text-[15px]")}>
                  <span className="sm:hidden">{t("create")}</span>
                  <span className="hidden sm:inline">{t("createPortrait")}</span>
                </Link>
                <MobileMenu links={[...links, ...(creationsHref ? [{ href: creationsHref, label: t("myCreations") }] : [])]} />
              </>
            )}
          </div>
        </div>
      </header>
    </>
  );
}

/**
 * Dog + cat mark. The two PNGs in /public/brand are alpha masks, so each
 * shape is painted with a theme token (maroon dog on light, cream on dark).
 */
function BrandMark({ className = "h-9 sm:h-10" }: { className?: string }) {
  const shape = (src: string, color: string) => (
    <span
      className={`absolute inset-0 ${color}`}
      style={{ maskImage: `url(${src})`, WebkitMaskImage: `url(${src})`, maskSize: "contain", WebkitMaskSize: "contain", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat", maskPosition: "center", WebkitMaskPosition: "center" }}
    />
  );
  return (
    <span aria-hidden className={`relative inline-block aspect-[444/395] shrink-0 ${className}`}>
      {shape("/brand/mark-dog.png", "bg-brand-dog")}
      {shape("/brand/mark-cat.png", "bg-brand-cat")}
    </span>
  );
}

export function SiteFooter() {
  const t = useTranslations("nav");
  const supportEmail = getEnv().SUPPORT_EMAIL;
  const linkCls = "text-on-band/75 transition hover:text-on-band";
  return (
    <footer className="mt-24 rounded-t-[2.5rem] bg-band text-on-band">
      <div className="mx-auto grid max-w-7xl gap-10 px-6 pb-10 pt-14 sm:px-10 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <p className="font-serif text-2xl font-semibold">
            Nordic <span className="italic text-brand-cat">Shop</span>
          </p>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-on-band/70">{t("footerBlurb", { city: site.city })}</p>
          <Link href="/create" className={buttonClasses("primary", "md", "mt-6")}>
            {t("createPortrait")}
          </Link>
        </div>
        <nav aria-label={t("explore")}>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold">{t("explore")}</p>
          <ul className="mt-4 space-y-2.5 text-sm">
            {HOME_SECTIONS.map((s) => (
              <li key={s}>
                <Link href={{ pathname: "/", hash: s }} className={linkCls}>
                  {t(`sections.${s}`)}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/gift-card" className={linkCls}>
                {t("giftCard")}
              </Link>
            </li>
          </ul>
        </nav>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold">{t("help")}</p>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>
              <a href={`mailto:${supportEmail}`} className={linkCls}>
                {supportEmail}
              </a>
            </li>
            <li>
              <Link href="/terms" className={linkCls}>
                {t("terms")}
              </Link>
            </li>
            <li>
              <Link href="/privacy" className={linkCls}>
                {t("privacy")}
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-on-band/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-6 py-6 text-xs text-on-band/60 sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <p>
            © {new Date().getFullYear()} {site.name} · {t("madeIn", { city: site.city })} · {t("businessId", { id: site.businessId })}
          </p>
          <p>{t("securePayment")}</p>
        </div>
      </div>
    </footer>
  );
}
