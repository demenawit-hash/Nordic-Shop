import type { PrintSpec } from "@/server/db/schema";

/**
 * Initial catalog & character recipes. Seeding is idempotent: characters,
 * products and delivery methods are upserted; a character's recipe gets a new
 * version when its prompt here changes (recipes are versioned, never mutated).
 */

const IDENTITY_LOCK =
  "The pet is the subject and must stay the exact same individual animal from the photo: identical head shape, face, eyes and " +
  "eye color, ears, muzzle, nose, fur color, fur length, coat pattern, every distinctive marking and its body build. Only the " +
  "clothing, accessories and setting change. It must be instantly recognizable to its owner; never replace it with a generic animal.";

/*
 * Flux Kontext has no negative prompt and reads "no hands" as a cue for hands,
 * so these blocks only describe what IS in the frame. Never name human body
 * parts or human roles (lady, king, warrior...) in a generation prompt: the
 * evaluator (server/ai/fal-vision.ts) is where human anatomy is rejected.
 */
const ANATOMY_LOCK =
  "It is a real {species} with its natural {species} head, neck and furry chest, with the costume draped over the " +
  "animal's own back and shoulders the way a pet wears a cape, with its furry chest showing.";

const COMPOSITION =
  "Close head-and-shoulders portrait: the painting shows the {species}'s head, neck and the top of its chest, and the bottom " +
  "edge of the canvas cuts across its chest. The {species} faces the viewer, centered, with " +
  "generous empty background above the head and on both sides. Fine-art oil painting, a single animal alone in the scene, " +
  "plain or architectural background, no text, no watermark, no frame.";

/** The modern studio looks: a fitted pet coat instead of a cape, photographed rather than painted. */
const MODERN_ANATOMY_LOCK =
  "It is a real {species} with its natural {species} head, neck, furry chest and its own {species} legs and paws, wearing " +
  "the garment as a fitted pet coat over its back and shoulders, the way a pet wears a coat.";

const MODERN_COMPOSITION =
  "Close head-and-shoulders portrait: the photo shows the {species}'s head, neck and the top of its chest, and the bottom " +
  "edge of the frame cuts across its chest. The {species} faces the viewer, centered, with generous empty background above " +
  "the head and on both sides. High-end editorial studio pet photograph, crisp focus, soft professional studio lighting, " +
  "a single animal alone in the scene, no text, no watermark, no frame.";

export type SeedCharacter = {
  slug: string;
  name: string;
  tagline: string;
  presentation: "feminine" | "masculine" | "neutral";
  accentColor: string;
  sortOrder: number;
  prompt: string;
};

/**
 * The character line-up. Order matters: it's the picker order (sortOrder),
 * arranged so the sample portraits alternate dog / cat. Characters
 * that disappear from this list are deactivated on the next seed, never
 * deleted, because existing artworks reference them.
 */
export const seedCharacters: readonly SeedCharacter[] = [
  {
    slug: "trendsetter",
    name: "The Trendsetter",
    tagline: "Street style, turned all the way up",
    presentation: "neutral",
    accentColor: "#e0b400",
    sortOrder: 1,
    prompt:
      "Photograph this exact {species} as a street-style fashion icon: a bright yellow zip-up hooded pet jacket, chunky " +
      "gold-studded collar with a round black tag, and mirrored aviator sunglasses resting on its muzzle. Seamless solid " +
      "sunny-yellow backdrop. Bold, playful, magazine-cover look. " +
      `${IDENTITY_LOCK} ${MODERN_ANATOMY_LOCK} ${MODERN_COMPOSITION}`,
  },
  {
    slug: "ermine-king",
    name: "The Ermine King",
    tagline: "Crowned in ermine and red velvet",
    presentation: "masculine",
    accentColor: "#9b1c22",
    sortOrder: 2,
    prompt:
      "Paint this exact {species} as royalty: a golden jewelled crown on its head, a crimson velvet royal cape with gold " +
      "embroidery and a thick white ermine collar draped over its back and shoulders, and an ornate gold collar on its fur, " +
      "resting on a blue velvet cushion. Dark, moody painterly backdrop. Photorealistic fine-art royal portrait with rich fabric textures. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "lady-in-green",
    name: "The Lady in Green",
    tagline: "Renaissance pearls and lace",
    presentation: "feminine",
    accentColor: "#1f6b3a",
    sortOrder: 3,
    prompt:
      "Paint this exact {species} in 16th-century Renaissance court dress: an emerald-green velvet cape with gold " +
      "embroidery draped over its back and shoulders, a white lace ruff around its neck, long strands of pearls and a ruby " +
      "pendant on its chest fur, and a small embroidered green velvet cap. Warm palace interior with an arched window " +
      "opening onto a soft Italian landscape. Museum-quality old-master oil painting. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "professor",
    name: "The Professor",
    tagline: "Tweed, a scarf and reading glasses",
    presentation: "masculine",
    accentColor: "#d4551a",
    sortOrder: 4,
    prompt:
      "Photograph this exact {species} as a thoughtful intellectual: a chunky grey knit pet sweater, a thick burnt-orange " +
      "cable-knit scarf wrapped around its neck and round tortoiseshell reading glasses on its muzzle. Seamless solid " +
      "burnt-orange backdrop. Warm, witty, sophisticated mood. " +
      `${IDENTITY_LOCK} ${MODERN_ANATOMY_LOCK} ${MODERN_COMPOSITION}`,
  },
  {
    slug: "diva",
    name: "The Diva",
    tagline: "Pink leather and cat-eye shades",
    presentation: "feminine",
    accentColor: "#e0457b",
    sortOrder: 5,
    prompt:
      "Photograph this exact {species} as a glamorous fashion diva: a glossy hot-pink leather zip-up pet jacket with a " +
      "high collar and oversized black cat-eye sunglasses resting on its muzzle. Seamless solid pastel-pink backdrop. " +
      "Chic, confident, high-fashion editorial look. " +
      `${IDENTITY_LOCK} ${MODERN_ANATOMY_LOCK} ${MODERN_COMPOSITION}`,
  },
  {
    slug: "medieval-lady",
    name: "Medieval Lady",
    tagline: "A graceful noblewoman of the castle",
    presentation: "feminine",
    accentColor: "#6b2e3e",
    sortOrder: 7,
    prompt:
      "Paint this exact {species} as medieval nobility: a deep wine-red velvet cape with gold " +
      "embroidered trim draped over its back and shoulders, a delicate jewelled circlet and a pearl necklace resting on its fur. Refined 15th-century portrait, warm natural " +
      "window light, softly lit stone castle interior with a tapestry behind. Premium oil painting with rich fabric textures. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "renaissance-lady",
    name: "Renaissance Lady",
    tagline: "An aristocrat painted by the Italian masters",
    presentation: "feminine",
    accentColor: "#3f5a4c",
    sortOrder: 9,
    prompt:
      "Paint this exact {species} as Italian Renaissance aristocracy: an emerald and gold brocade " +
      "cape draped over its back and shoulders, a fine lace collar around its neck and a pearl and ruby pendant on its chest fur. " +
      "Soft chiaroscuro and sfumato, warm umber background with a hint of " +
      "landscape. Museum-quality old-master oil painting with subtle canvas texture. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "royal-queen",
    name: "Royal Queen",
    tagline: "A majestic queen in her palace",
    presentation: "feminine",
    accentColor: "#4a2c6b",
    sortOrder: 6,
    prompt:
      "Paint this exact {species} as royalty: a luxurious royal-blue velvet cape with gold " +
      "embroidery and white ermine trim draped over its back and shoulders, and a diamond tiara on its head. Grand classical royal portrait, dramatic but soft lighting, " +
      "elegant palace interior with marble columns and a draped velvet curtain. Sophisticated, dignified, never cartoonish. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "medieval-lord",
    name: "Medieval Lord",
    tagline: "A noble lord of the great hall",
    presentation: "masculine",
    accentColor: "#5a3a22",
    sortOrder: 11,
    prompt:
      "Paint this exact {species} as a medieval noble: a heavy dark green velvet mantle with embroidered " +
      "heraldic details draped over its back and shoulders, fastened at the neck with a gold brooch. Classical " +
      "portrait in a torch-lit stone castle hall with a banner behind. Premium historical oil painting. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "viking-warrior",
    name: "Viking Warrior",
    tagline: "A fearless Norse warrior of the fjords",
    presentation: "masculine",
    accentColor: "#3f5566",
    sortOrder: 8,
    prompt:
      "Paint this exact {species} in Viking dress: a heavy fur and wool mantle draped " +
      "over its back and shoulders, fastened at the neck with a bronze Norse brooch, and a braided leather collar with iron " +
      "details. Dramatic natural overcast light, misty Nordic fjord and mountains behind. " +
      "Realistic painterly style, not cartoonish. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "renaissance-nobleman",
    name: "Renaissance Nobleman",
    tagline: "A wealthy aristocrat of the old masters",
    presentation: "masculine",
    accentColor: "#4b5d3a",
    sortOrder: 13,
    prompt:
      "Paint this exact {species} as 16th-century Renaissance nobility: a black and gold " +
      "brocade cape draped over its back and shoulders, a fine white lace ruff collar around its neck, a heavy gold chain of " +
      "office resting on its chest fur and a velvet cap. Classical European portrait " +
      "composition, soft chiaroscuro, warm dark background. Museum-quality old-master oil painting with subtle canvas texture. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "royal-king",
    name: "Royal King",
    tagline: "A crowned monarch in velvet and gold",
    presentation: "masculine",
    accentColor: "#8a1c2b",
    sortOrder: 12,
    prompt:
      "Paint this exact {species} as a crowned monarch: an ornate jewelled gold crown, a crimson velvet " +
      "royal cape with white ermine trim draped over its back and shoulders and a heavy gold chain on its chest fur, before a gilded carved wall. Classical royal court " +
      "portrait, rich warm light, deep burgundy palace background with a draped curtain. Premium fine-art oil painting. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
  {
    slug: "general",
    name: "The General",
    tagline: "A decorated commander of the imperial army",
    presentation: "masculine",
    accentColor: "#1f2a44",
    sortOrder: 10,
    prompt:
      "Paint this exact {species} in 19th-century imperial military dress: a dark navy " +
      "military cape with gold oak-leaf embroidery and gold fringed epaulettes draped over its back and shoulders, a high " +
      "gold-embroidered collar around its neck, a crimson silk sash and an enamelled cross medal on its chest fur. Dark umber background. Museum-quality old-master oil painting " +
      "with visible brushwork and subtle canvas texture. " +
      `${IDENTITY_LOCK} ${ANATOMY_LOCK} ${COMPOSITION}`,
  },
];

/**
 * Seedream 4 rather than FLUX Kontext: in side-by-side trials on the same
 * photos and prompts, Kontext painted a human torso, arms or hands under the
 * pet's head in every portrait, while Seedream kept a real animal body.
 */
export const DEFAULT_GENERATION_MODEL = "fal-ai/bytedance/seedream/v4/edit";

export const defaultRecipe = {
  provider: "fal",
  // 3:4 rather than 2:3: a taller canvas invites the model to fill it with a seated body (arms, hands, lap).
  aspectRatio: "3:4",
};

/** Model-specific request parameters (Kontext's guidance settings mean nothing to Seedream). */
export function recipeParams(model: string): Record<string, unknown> {
  return model.includes("kontext") ? { guidance_scale: 3.5, safety_tolerance: "2", output_format: "png" } : {};
}

export const a3Spec: PrintSpec = { widthMm: 297, heightMm: 420, dpi: 300, marginMm: 18, background: "#f6f1e8" };
export const a4Spec: PrintSpec = { widthMm: 210, heightMm: 297, dpi: 300, marginMm: 13, background: "#f6f1e8" };

/**
 * One product in two sizes. The slug is an internal identifier (kept for
 * existing orders and translations). Prices are only set on first insert:
 * after that they are managed in the database.
 */
export const seedProducts = [
  {
    slug: "a3-premium-print",
    name: "Premium Pet Portrait Print",
    description:
      "Museum-quality print on heavyweight matte fine-art paper with an elegant cream border, in A4 or A3. Ready for a standard frame.",
    sortOrder: 1,
    variants: [
      { sku: "PRINT-A4", name: "A4 (21 × 29.7 cm)", priceCents: 4999, unitCostCents: 600, printSpec: a4Spec, isDefault: false },
      { sku: "PRINT-A3", name: "A3 (29.7 × 42 cm)", priceCents: 6999, unitCostCents: 900, printSpec: a3Spec, isDefault: true },
    ],
  },
] as const;

export const seedDeliveryMethods = [
  {
    code: "local_delivery",
    name: "Local delivery",
    description: "Hand-delivered to your door in the Jyväskylä area within 7 business days.",
    feeCents: 0,
    costCents: 500,
    requiresAddress: true,
    sortOrder: 1,
  },
] as const;
