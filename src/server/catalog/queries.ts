import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { productVariants } from "@/server/db/schema";
import { listActiveCharacters } from "@/server/artworks/service";
import { characterSamples } from "@/config/character-samples";
import { seedCharacters, seedProducts } from "./seed-data";
import { log } from "@/lib/logger";

export type PublicCharacter = {
  slug: string;
  name: string;
  tagline: string;
  presentation: "feminine" | "masculine" | "neutral";
  cardImage: string | null;
  accentColor: string;
};
export type PublicVariant = { sku: string; name: string; priceCents: number };
/** `priceCents` is the lowest price ("from …"); `variants` are the sizes, cheapest first. */
export type PublicProduct = { slug: string; sku: string; name: string; description: string; variantName: string; priceCents: number; currency: string; variants: PublicVariant[] };

/** Landing/create page data with a static fallback so the page never errors for ad traffic. */
export async function getStorefront(): Promise<{ characters: PublicCharacter[]; product: PublicProduct }> {
  try {
    const db = await getDb();
    const characters = (await listActiveCharacters()).map(({ id: _id, ...c }) => ({ ...c, cardImage: c.cardImage ?? characterSamples[c.slug] ?? null }));
    const v = await db.query.productVariants.findFirst({
      where: and(eq(productVariants.isDefault, true), eq(productVariants.active, true)),
      with: { product: true },
    });
    if (characters.length && v) {
      const sizes = await db.query.productVariants.findMany({
        where: and(eq(productVariants.productId, v.productId), eq(productVariants.active, true)),
        orderBy: asc(productVariants.priceCents),
      });
      const variants = sizes.map((x) => ({ sku: x.sku, name: x.name, priceCents: x.priceCents }));
      return {
        characters,
        product: { slug: v.product.slug, sku: v.sku, name: v.product.name, description: v.product.description, variantName: v.name, priceCents: variants[0]?.priceCents ?? v.priceCents, currency: v.currency, variants },
      };
    }
  } catch (err) {
    log.error("storefront_query_failed", { err });
  }
  const p = seedProducts[0];
  return {
    characters: seedCharacters.map((c) => ({
      slug: c.slug,
      name: c.name,
      tagline: c.tagline,
      presentation: c.presentation,
      cardImage: characterSamples[c.slug] ?? null,
      accentColor: c.accentColor,
    })),
    product: {
      slug: p.slug,
      sku: p.variants[1].sku,
      name: p.name,
      description: p.description,
      variantName: p.variants[1].name,
      priceCents: p.variants[0].priceCents,
      currency: "EUR",
      variants: p.variants.map((x) => ({ sku: x.sku, name: x.name, priceCents: x.priceCents })),
    },
  };
}
