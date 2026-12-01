/**
 * Translated display text for database-backed records. Lookups are keyed by
 * stable identifiers (character slug, product slug, variant SKU, delivery
 * code); the stored English value is the fallback, so new catalog rows work
 * before they have translations.
 */
export type Translator = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean };

const tr = (t: Translator, key: string, fallback: string) => (t.has(key) ? t(key) : fallback);

export const characterName = (t: Translator, slug: string, fallback: string) => tr(t, `characters.${slug}.name`, fallback);
export const characterTagline = (t: Translator, slug: string, fallback: string) => tr(t, `characters.${slug}.tagline`, fallback);
/** The character as it follows "{pet} as …" (English: "a Royal King"; Finnish essive: "kuninkaana"). */
export const characterAs = (t: Translator, slug: string, fallback: string) => tr(t, `characters.${slug}.as`, fallback);

export const productName = (t: Translator, slug: string, fallback: string) => tr(t, `catalog.products.${slug}.name`, fallback);
export const productDescription = (t: Translator, slug: string, fallback: string) => tr(t, `catalog.products.${slug}.description`, fallback);
export const variantName = (t: Translator, sku: string, fallback: string) => tr(t, `catalog.variants.${sku}`, fallback);
export const deliveryName = (t: Translator, code: string, fallback: string) => tr(t, `catalog.delivery.${code}.name`, fallback);
export const deliveryDescription = (t: Translator, code: string, fallback: string) => tr(t, `catalog.delivery.${code}.description`, fallback);

/** API errors carry a stable `code`; the customer sees it in their language (never raw English from the server). */
export const apiErrorMessage = (t: Translator, code: string | undefined) => (code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t("errors.GENERIC"));

/** A failed photo check: file-level rejections carry an error `code` (+ params); suitability rejections a `reason`. */
export function photoRejectionMessage(t: Translator, result: { reason?: string; code?: string; params?: Record<string, string | number> }) {
  if (result.code) return t.has(`photoRejection.${result.code}`) ? t(`photoRejection.${result.code}`, result.params) : apiErrorMessage(t, result.code);
  return result.reason && t.has(`photoRejection.${result.reason}`) ? t(`photoRejection.${result.reason}`) : t("photoRejection.default");
}
