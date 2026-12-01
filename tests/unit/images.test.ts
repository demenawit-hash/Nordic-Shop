import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decideEvaluation } from "@/server/ai/anthropic";
import { buildPrompt } from "@/server/generation/pipeline";
import { normalizeUpload, sniffImageType } from "@/server/images/normalize";
import { effectiveDpi, fitArt, printPixelSize, subjectCenterX } from "@/server/images/render";
import { a3Spec } from "@/server/catalog/seed-data";

describe("image handling", () => {
  it("sniffs real file types from magic bytes", async () => {
    expect(sniffImageType(await sharp({ create: { width: 10, height: 10, channels: 3, background: "#000" } }).jpeg().toBuffer())).toBe("jpeg");
    expect(sniffImageType(await sharp({ create: { width: 10, height: 10, channels: 3, background: "#000" } }).png().toBuffer())).toBe("png");
    expect(sniffImageType(await sharp({ create: { width: 10, height: 10, channels: 3, background: "#000" } }).webp().toBuffer())).toBe("webp");
    const heicHeader = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), Buffer.alloc(16)]);
    expect(sniffImageType(heicHeader)).toBe("heic");
    expect(sniffImageType(Buffer.from("%PDF-1.7 not an image"))).toBeNull();
  });

  it("applies EXIF orientation and rejects tiny images", async () => {
    const rotated = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#888" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const n = await normalizeUpload(rotated, { minPx: 512 });
    expect([n.width, n.height]).toEqual([600, 800]);
    const tiny = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#888" } }).png().toBuffer();
    await expect(normalizeUpload(tiny, { minPx: 512 })).rejects.toThrow(/too small/);
  });

  it("A3 print geometry and DPI gating", () => {
    expect(printPixelSize(a3Spec)).toEqual({ width: 3508, height: 4961, margin: 213 });
    // raw 2:3 AI output is far below print quality; 4x upscale is enough
    expect(effectiveDpi(832, 1248, a3Spec)).toBeLessThan(100);
    expect(effectiveDpi(3328, 4992, a3Spec)).toBeGreaterThanOrEqual(300);
  });
});

describe("ai helpers", () => {
  it("builds species-aware prompts", () => {
    expect(buildPrompt("the same {species} as a king", "cat")).toBe("the same cat as a king");
    expect(buildPrompt("the same {species}", "unknown")).toBe("the same pet");
  });

  const clean = {
    same_animal: "yes" as const,
    identity_score: 0.85,
    character_match: true,
    character_score: 0.9,
    defects: {
      malformed_face: false,
      broken_eyes: false,
      duplicated_features: false,
      extra_or_missing_limbs: false,
      severe_distortion: false,
      text_or_watermark: false,
      multiple_animals: false,
      human_present: false,
      human_anatomy: false,
    },
    premium_composition: true,
    technical_score: 0.9,
  };

  it("passes clean results and fails on any blocking defect", () => {
    expect(decideEvaluation(clean, "t").passed).toBe(true);
    expect(decideEvaluation({ ...clean, defects: { ...clean.defects, broken_eyes: true } }, "t").passed).toBe(false);
    expect(decideEvaluation({ ...clean, same_animal: "no" }, "t").issues).toContain("identity_mismatch");
    // human hands / fingers / a humanoid body always block the portrait
    const hands = decideEvaluation({ ...clean, defects: { ...clean.defects, human_anatomy: true } }, "t");
    expect(hands.passed).toBe(false);
    expect(hands.issues).toContain("human_anatomy");
    expect(decideEvaluation({ ...clean, identity_score: 0.3 }, "t").passed).toBe(false);
    // weak composition alone is recorded but not blocking
    const weak = decideEvaluation({ ...clean, premium_composition: false }, "t");
    expect(weak.passed).toBe(true);
    expect(weak.issues).toContain("weak_composition");
  });
});

describe("pet-centered crop", () => {
  // a dark "pet" on a yellow studio backdrop, sitting left of center
  const offCenter = () =>
    sharp({ create: { width: 900, height: 1200, channels: 3, background: "#f5c400" } })
      .composite([{ input: { create: { width: 300, height: 900, channels: 3, background: "#151515" } }, left: 250, top: 300 }])
      .png()
      .toBuffer();

  it("finds the pet on a plain backdrop", async () => {
    expect(await subjectCenterX(await offCenter())).toBeCloseTo(400 / 900, 1);
  });

  it("gives up on busy backgrounds", async () => {
    const noise = Buffer.alloc(300 * 400 * 3).map((_, i) => (i * 7919) % 251);
    expect(await subjectCenterX(await sharp(noise, { raw: { width: 300, height: 400, channels: 3 } }).png().toBuffer())).toBeNull();
  });

  it("centers the crop on the pet", async () => {
    const { data, info } = await (await fitArt(await offCenter(), 680, 1000)).raw().toBuffer({ resolveWithObject: true });
    const row = 600 * info.width * info.channels;
    const dark = [...Array(info.width).keys()].filter((x) => data[row + x * info.channels]! < 80);
    const mid = (dark[0]! + dark.at(-1)!) / 2;
    expect(Math.abs(mid - info.width / 2)).toBeLessThan(info.width * 0.1);
  });
});
