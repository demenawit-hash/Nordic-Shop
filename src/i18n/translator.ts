import { createTranslator, type AbstractIntlMessages } from "next-intl";
import en from "../../messages/en.json";
import fi from "../../messages/fi.json";
import type { Translator } from "./catalog";
import { routing, type Locale } from "./routing";

const MESSAGES: Record<Locale, AbstractIntlMessages> = { en, fi };

/** A translator for server code outside a page render (route handlers, services, tests). */
export function translatorFor(locale: string | undefined): Translator {
  const l: Locale = (routing.locales as readonly string[]).includes(locale ?? "") ? (locale as Locale) : routing.defaultLocale;
  // Keys are plain strings here, like the catalog helpers expect.
  return createTranslator({ locale: l, messages: MESSAGES[l] }) as unknown as Translator;
}
