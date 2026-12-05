"use client";

import { useLocale, useTranslations } from "next-intl";
import { christmas, formatDeadline } from "@/config/christmas";
import { site } from "@/config/site";
import { Link } from "@/i18n/navigation";

/** The visitor's own date as YYYY-MM-DD. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * The top bar. In the Christmas season it shows the order deadline, and after
 * the deadline it promotes gift cards instead (config/christmas.ts).
 * Rendered on the client so the cached homepage still shows the right message for today.
 */
export function AnnouncementBar() {
  const t = useTranslations("nav");
  const locale = useLocale();
  const b = (c: React.ReactNode) => <strong className="font-semibold">{c}</strong>;
  const date = today();
  const season = date >= christmas.season.start && date <= christmas.season.end;
  const beforeDeadline = date <= christmas.orderDeadline;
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
