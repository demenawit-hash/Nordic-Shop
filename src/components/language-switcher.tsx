"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { getPathname, usePathname } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { cn } from "@/lib/utils";

/**
 * Switches language on the current page (path, query and #hash are kept).
 * next-intl's middleware stores the choice in the NEXT_LOCALE cookie, so it
 * is used again on later visits. A full navigation is used on purpose: it
 * updates <html lang> and every component's messages together.
 */
export function LanguageSwitcher({ className }: { className?: string }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const pathname = usePathname();
  const [pending, setPending] = useState(false);

  function switchTo(next: Locale) {
    if (next === locale) return;
    setPending(true);
    const { search, hash } = window.location;
    window.location.assign(`${getPathname({ href: pathname, locale: next })}${search}${hash}`);
  }

  return (
    <div role="group" aria-label={t("language")} className={cn("flex h-10 items-center rounded-full bg-surface p-1 text-xs shadow-[0_0_0_1px_var(--color-line)]", pending && "opacity-60", className)}>
      {routing.locales.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === locale}
          aria-label={t(`localeName.${l}`)}
          onClick={() => switchTo(l)}
          className={cn("h-8 rounded-full px-2.5 font-semibold uppercase transition", l === locale ? "bg-ink text-paper" : "text-ink-soft hover:text-ink")}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
