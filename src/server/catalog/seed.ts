import { desc, eq, notInArray } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { characterRecipes, characters, deliveryMethods, products, productVariants } from "@/server/db/schema";
import { defaultRecipe, recipeParams, seedCharacters, seedDeliveryMethods, seedProducts } from "./seed-data";

export async function seedCatalog(db: Database, opts: { model: string }) {
  for (const c of seedCharacters) {
    const [row] = await db
      .insert(characters)
      .values({ slug: c.slug, name: c.name, tagline: c.tagline, presentation: c.presentation, accentColor: c.accentColor, sortOrder: c.sortOrder, cardImage: null })
      .onConflictDoUpdate({
        target: characters.slug,
        set: { name: c.name, tagline: c.tagline, presentation: c.presentation, accentColor: c.accentColor, sortOrder: c.sortOrder, active: true },
      })
      .returning();
    if (!row) continue;
    // Recipes are versioned, never edited: a changed prompt or model becomes a new active version and the
    // old one is deactivated (existing artworks keep pointing at the version they were made with).
    const recipes = await db.query.characterRecipes.findMany({ where: eq(characterRecipes.characterId, row.id), orderBy: desc(characterRecipes.version) });
    const active = recipes.find((r) => r.active);
    if (active?.promptTemplate === c.prompt && active.model === opts.model) continue;
    await db.transaction(async (tx) => {
      if (active) await tx.update(characterRecipes).set({ active: false }).where(eq(characterRecipes.id, active.id));
      await tx.insert(characterRecipes).values({
        characterId: row.id,
        version: (recipes[0]?.version ?? 0) + 1,
        provider: active?.provider ?? defaultRecipe.provider,
        model: opts.model,
        promptTemplate: c.prompt,
        aspectRatio: defaultRecipe.aspectRatio,
        params: recipeParams(opts.model),
        active: true,
      });
    });
  }

  // Retire characters that are no longer in the line-up (kept for existing artworks).
  await db
    .update(characters)
    .set({ active: false })
    .where(notInArray(characters.slug, seedCharacters.map((c) => c.slug)));

  for (const p of seedProducts) {
    const [prod] = await db
      .insert(products)
      .values({ slug: p.slug, name: p.name, description: p.description, sortOrder: p.sortOrder })
      .onConflictDoUpdate({ target: products.slug, set: { name: p.name, description: p.description } })
      .returning();
    if (!prod) continue;
    for (const v of p.variants) {
      await db
        .insert(productVariants)
        .values({ productId: prod.id, ...v })
        // Price is deliberately NOT overwritten on re-seed: it is managed in the DB for experiments.
        .onConflictDoUpdate({ target: productVariants.sku, set: { name: v.name, printSpec: v.printSpec } });
    }
  }

  for (const d of seedDeliveryMethods) {
    await db
      .insert(deliveryMethods)
      .values({ ...d })
      .onConflictDoUpdate({ target: deliveryMethods.code, set: { name: d.name, description: d.description, requiresAddress: d.requiresAddress, active: true } });
  }
  // Retire delivery methods no longer offered (e.g. pickup); past orders keep their method code.
  await db
    .update(deliveryMethods)
    .set({ active: false })
    .where(notInArray(deliveryMethods.code, seedDeliveryMethods.map((d) => d.code)));
}
