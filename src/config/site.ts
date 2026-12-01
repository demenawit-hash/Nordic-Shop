/** Brand & copy configuration. Change here, not in components. */
export const site = {
  name: "Nordic Shop",
  shortName: "Nordic Shop",
  tagline: "Turn your pet into a work of art.",
  description:
    "Turn a photo of your dog or cat into a historical portrait (a Medieval Lady, a Viking Warrior, a Royal King and more), printed on museum-quality A3 paper and delivered by hand in Jyväskylä.",
  city: "Jyväskylä",
  /** Finnish Business ID (Y-tunnus). */
  businessId: "1234567-8",
  /** Business name shown on the legal pages. */
  legalName: "Nordic Shop Oy",
  turnaround: "Printed and delivered within 7 business days",
};

/**
 * Before/after examples for the landing page. Add real results from your
 * evaluation runs here (files in /public/examples). These are the single
 * most important conversion asset — use your best real outputs.
 */
export const examples: { before: string; after: string; character: string; petName: string }[] = [];

/** Portrait shown in the landing-page hero (when there's no before/after example). */
export const heroPortrait = { src: "/hero.webp", alt: "A golden retriever as a Renaissance nobleman" };

/**
 * Characters whose sample portraits play in the landing-page hero slideshow
 * (images from config/character-samples.ts, titles from the character translations).
 */
export const heroSlideshow = ["trendsetter", "ermine-king", "lady-in-green", "professor", "diva"] as const;
