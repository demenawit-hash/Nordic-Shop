import { mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

/** Creates test photos: a detailed "pet" photo and a blurry one. */
export default async function globalSetup() {
  const dir = path.join(process.cwd(), "e2e", ".fixtures");
  mkdirSync(dir, { recursive: true });
  const width = 1400;
  const height = 1800;
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const n = ((x * 7919) ^ (y * 104729)) & 0x3f;
      const inPet = (x - 700) ** 2 / 420 ** 2 + (y - 850) ** 2 / 520 ** 2 < 1;
      raw[i] = inPet ? 150 + n : 60 + n;
      raw[i + 1] = inPet ? 100 + n : 90 + n;
      raw[i + 2] = inPet ? 60 + n : 120 + n;
    }
  await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 92 }).toFile(path.join(dir, "pet.jpg"));
  await sharp({ create: { width: 1200, height: 1500, channels: 3, background: "#9a8070" } }).jpeg().toFile(path.join(dir, "blurry.jpg"));
}
