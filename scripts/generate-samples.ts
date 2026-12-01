/**
 * Generates one sample portrait per character from a single pet photo, using
 * the configured image provider (set IMAGE_PROVIDER=fal + FAL_KEY for real
 * results), and writes them to public/characters/<slug>.webp plus the
 * manifest in src/config/character-samples.ts.
 *
 *   npm run samples:generate -- ./my-dog.jpg [slug ...]
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { getAi } from "../src/server/ai";
import { downloadImage } from "../src/server/ai/http";
import { seedCharacters, defaultRecipe, recipeParams, DEFAULT_GENERATION_MODEL } from "../src/server/catalog/seed-data";
import { buildPrompt } from "../src/server/generation/pipeline";
import { normalizeUpload } from "../src/server/images/normalize";
import { characterSamples } from "../src/config/character-samples";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const [photoPath, ...only] = process.argv.slice(2);
  if (!photoPath) throw new Error("Usage: npm run samples:generate -- <pet-photo> [slug ...]");
  const species = (process.env.SAMPLE_SPECIES ?? "dog") as "dog" | "cat";
  const { generator } = getAi();
  if (generator.name === "mock") console.warn("IMAGE_PROVIDER is mock: samples will be tinted copies of the photo, not real portraits.");

  const source = (await normalizeUpload(readFileSync(photoPath), { minPx: 512 })).buffer;
  const outDir = path.join(process.cwd(), "public", "characters");
  mkdirSync(outDir, { recursive: true });
  const manifest: Record<string, string> = { ...characterSamples };

  for (const c of seedCharacters) {
    if (only.length && !only.includes(c.slug)) continue;
    process.stdout.write(`${c.slug}… `);
    const job = await generator.generate({
      sourceImage: source,
      prompt: buildPrompt(c.prompt, species),
      model: process.env.FAL_GENERATION_MODEL ?? DEFAULT_GENERATION_MODEL,
      aspectRatio: defaultRecipe.aspectRatio,
      params: recipeParams(process.env.FAL_GENERATION_MODEL ?? DEFAULT_GENERATION_MODEL),
      seed: Math.floor(Math.random() * 2_000_000_000),
      accentColor: c.accentColor,
    });
    for (let i = 0; ; i++) {
      const st = await generator.getStatus(job.jobId);
      if (st.status === "failed") throw new Error(`${c.slug}: ${st.error}`);
      if (st.status === "completed") {
        const data = st.image.data ?? (st.image.url ? await downloadImage(generator.name, st.image.url) : null);
        if (!data) throw new Error(`${c.slug}: no image`);
        // Cards are 4:5; crop from the 2:3 portrait keeping the face.
        const file = `${c.slug}.webp`;
        await sharp(data).resize({ width: 800, height: 1000, fit: "cover", position: "attention" }).webp({ quality: 84 }).toFile(path.join(outDir, file));
        manifest[c.slug] = `/characters/${file}`;
        console.log("done");
        break;
      }
      if (i > 120) throw new Error(`${c.slug}: timed out`);
      await sleep(2000);
    }
  }

  const body = Object.entries(manifest)
    .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
    .join("\n");
  const file = path.join(process.cwd(), "src", "config", "character-samples.ts");
  const src = readFileSync(file, "utf8").replace(
    /export const characterSamples[\s\S]*$/,
    `export const characterSamples: Record<string, string> = {\n${body}\n};\n`,
  );
  writeFileSync(file, src);
  console.log(`Wrote ${Object.keys(manifest).length} samples. Review them in public/characters before deploying.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
