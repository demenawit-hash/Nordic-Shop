import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { resetEnvCache } from "@/lib/env";
import { seedCatalog } from "@/server/catalog/seed";
import { closeDb, getDb, setDbForTesting } from "@/server/db/client";
import { setAiForTesting } from "@/server/ai";
import { setEmailForTesting, type EmailMessage, type EmailProvider } from "@/server/email";
import { setPaymentsForTesting } from "@/server/payments";
import { setStorageForTesting } from "@/server/storage";

export class CapturingEmail implements EmailProvider {
  readonly name = "capture";
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage) {
    this.sent.push(msg);
  }
}

let appliedOverrides: string[] = [];

/** Fresh in-memory Postgres (PGlite), migrated + seeded, and temp storage. */
export async function setupTestEnv(overrides: Record<string, string> = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pet-test-"));
  // Overrides from a previous test must not leak into this one.
  for (const k of appliedOverrides) delete process.env[k];
  appliedOverrides = Object.keys(overrides);
  Object.assign(process.env, { LOCAL_STORAGE_DIR: dir, DATABASE_URL: "pglite://memory", MOCK_EVAL_MODE: "pass", ...overrides });
  resetEnvCache();
  setDbForTesting(undefined);
  setStorageForTesting(null);
  setAiForTesting({});
  setPaymentsForTesting(null);
  const email = new CapturingEmail();
  setEmailForTesting(email);
  const db = await getDb();
  await seedCatalog(db, { model: "mock-model" });
  return { db, email, storageDir: dir };
}

export async function teardownTestEnv() {
  await closeDb();
}

/** A detailed synthetic "photo" (noise texture) that passes the blur check. */
export async function makeTestPhoto(width = 1200, height = 1500, format: "jpeg" | "png" | "webp" = "jpeg") {
  const channels = 3;
  const raw = Buffer.alloc(width * height * channels);
  let seed = 42;
  for (let i = 0; i < raw.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    raw[i] = (seed >> 16) & 0xff;
  }
  const img = sharp(raw, { raw: { width, height, channels } }).withExif({ IFD0: { Make: "TestPhone" }, GPS: { GPSLatitude: "62/1 14/1 0/1", GPSLatitudeRef: "N" } } as never);
  return format === "png" ? img.png().toBuffer() : format === "webp" ? img.webp().toBuffer() : img.jpeg({ quality: 90 }).toBuffer();
}

export async function makeBlurryPhoto() {
  return sharp({ create: { width: 1200, height: 1500, channels: 3, background: "#a08060" } }).jpeg().toBuffer();
}
