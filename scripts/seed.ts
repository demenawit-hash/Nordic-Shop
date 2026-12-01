import { getDb, closeDb } from "../src/server/db/client";
import { seedCatalog } from "../src/server/catalog/seed";
import { DEFAULT_GENERATION_MODEL } from "../src/server/catalog/seed-data";

async function main() {
  const db = await getDb();
  await seedCatalog(db, { model: process.env.FAL_GENERATION_MODEL ?? DEFAULT_GENERATION_MODEL });
  await closeDb();
  console.log("Seed complete: characters, recipes, products, delivery methods");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
