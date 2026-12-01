import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["en", "fi"],
  defaultLocale: "fi",
  localePrefix: "always",
  // Remember the visitor's choice for a year (next-intl's default is a session cookie).
  localeCookie: { maxAge: 60 * 60 * 24 * 365 },
});

export type Locale = (typeof routing.locales)[number];

/** BCP 47 tag used for number/currency formatting (EUR: "€39" in English, "39 €" in Finnish). */
export const intlLocale = (locale: string) => (locale === "fi" ? "fi-FI" : "en-IE");
