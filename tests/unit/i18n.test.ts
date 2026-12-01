import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import fi from "../../messages/fi.json";
import { apiErrorMessage, characterAs, characterName, deliveryName, photoRejectionMessage, productName } from "@/i18n/catalog";
import { intlLocale } from "@/i18n/routing";
import { translatorFor } from "@/i18n/translator";
import { formatPrice } from "@/lib/utils";
import { seedCharacters, seedDeliveryMethods, seedProducts } from "@/server/catalog/seed-data";

type Tree = { [k: string]: string | Tree };
const keys = (o: Tree, p = ""): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [`${p}${k}`] : keys(v, `${p}${k}.`)));

describe("i18n messages", () => {
  it("English and Finnish have the same keys", () => {
    expect(keys(fi as Tree).sort()).toEqual(keys(en as Tree).sort());
  });

  it("every seeded character, product and delivery method has translations", () => {
    for (const locale of ["en", "fi"]) {
      const t = translatorFor(locale);
      for (const c of seedCharacters) {
        expect(t.has(`characters.${c.slug}.name`), `${locale} ${c.slug}`).toBe(true);
        expect(t.has(`characters.${c.slug}.as`), `${locale} ${c.slug}.as`).toBe(true);
      }
      for (const p of seedProducts) expect(t.has(`catalog.products.${p.slug}.name`)).toBe(true);
      for (const d of seedDeliveryMethods) expect(t.has(`catalog.delivery.${d.code}.name`)).toBe(true);
    }
  });
});

describe("catalog helpers", () => {
  const t = translatorFor("fi");

  it("translate by stable id and fall back to the stored value", () => {
    expect(characterName(t, "royal-king", "Royal King")).toBe("Kuningas");
    expect(characterAs(t, "royal-king", "Royal King")).toBe("kuninkaana");
    expect(characterName(t, "brand-new-character", "Brand New")).toBe("Brand New");
    expect(productName(t, "a3-premium-print", "x")).toBe("Premium-lemmikkimuotokuva");
    expect(deliveryName(t, "pickup", "Pickup")).toBe("Nouto");
  });

  it("translate API errors by code, never showing an unknown code", () => {
    expect(apiErrorMessage(t, "RATE_LIMITED")).toMatch(/liian nopeasti/);
    expect(apiErrorMessage(t, "SOMETHING_NEW")).toBe(fi.errors.GENERIC);
    expect(apiErrorMessage(t, undefined)).toBe(fi.errors.GENERIC);
  });

  it("distinguish a low-resolution file from a pet that is small in the frame", () => {
    expect(photoRejectionMessage(t, { reason: "too_small", code: "TOO_SMALL", params: { width: 447, height: 447, minPx: 512 } })).toContain("447 × 447");
    expect(photoRejectionMessage(t, { reason: "too_small" })).toBe(fi.photoRejection.too_small);
    expect(photoRejectionMessage(t, { reason: "unknown" })).toBe(fi.photoRejection.default);
  });

  it("builds the Stripe line item in the customer's language", () => {
    const line = (locale: string) => {
      const tr = translatorFor(locale);
      return tr("catalog.lineItem", { product: productName(tr, "a3-premium-print", ""), character: characterName(tr, "viking-warrior", "") });
    };
    expect(line("en")).toBe("Premium Pet Portrait Print — Viking Warrior");
    expect(line("fi")).toBe("Premium-lemmikkimuotokuva – Viikinkisoturi");
    expect(line("de")).toBe(line("fi")); // unknown locale → default (Finnish)
  });
});

describe("EUR formatting", () => {
  it("follows the locale's conventions", () => {
    expect(formatPrice(3900, "EUR", intlLocale("en"))).toBe("€39");
    expect(formatPrice(3900, "EUR", intlLocale("fi")).replace(/\s/g, " ")).toBe("39 €");
    expect(formatPrice(3950, "EUR", intlLocale("fi")).replace(/\s/g, " ")).toBe("39,50 €");
  });
});
