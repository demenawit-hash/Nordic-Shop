import { describe, expect, it } from "vitest";
import { petPhotoEmailUrl, verifyPetPhotoToken } from "@/server/email/assets";
import { orderConfirmationEmail, type PaymentConfirmation } from "@/server/email/templates";

const base: PaymentConfirmation = {
  orderNumber: 1001,
  totalCents: 3900,
  currency: "EUR",
  customerName: "Aino <b>Virtanen</b>",
  deliveryMethodCode: "local_delivery",
  locale: "fi",
  paidAt: new Date("2026-10-11T12:30:00Z"),
  petName: "Max",
  character: { slug: "general", name: "The General" },
  petPhotoUrl: "https://example.com/api/email/pet?t=abc",
};

describe("payment confirmation email", () => {
  it("is written in the order's language with the payment details", () => {
    const fi = orderConfirmationEmail("a@b.c", base);
    expect(fi.subject).toBe("Maksu vastaanotettu – tilaus #1001");
    expect(fi.html).toContain('<html lang="fi">');
    expect(fi.html).toContain("Max kenraalina");
    expect(fi.html).toMatch(/39\s€ EUR/);
    expect(fi.html).toContain("11. lokakuuta 2026");
    expect(fi.text).toContain("Tilausnumero: #1001");

    const en = orderConfirmationEmail("a@b.c", { ...base, locale: "en" });
    expect(en.subject).toBe("Payment received — order #1001");
    expect(en.html).toContain("Max as the General");
    expect(en.html).toContain("€39 EUR");
    expect(en.html).toContain("What happens next");
  });

  it("uses the pet photo as the hero, falls back to the banner, and escapes customer input", () => {
    const withPhoto = orderConfirmationEmail("a@b.c", base);
    expect(withPhoto.html).toContain('src="https://example.com/api/email/pet?t=abc"');
    expect(withPhoto.html).not.toContain("<b>Virtanen</b>");
    expect(withPhoto.html).toContain("Aino &lt;b&gt;Virtanen&lt;/b&gt;");

    const noPhoto = orderConfirmationEmail("a@b.c", { ...base, petPhotoUrl: null, petName: null });
    expect(noPhoto.html).toContain("/email/banner.jpg");
    expect(noPhoto.html).toContain("Lemmikkisi kenraalina");
    // the delivery journey is always there, animated only via the <style> block
    expect(noPhoto.html).toContain("/email/van.png");
    expect(noPhoto.html).toContain("prefers-reduced-motion:no-preference");
  });
});

describe("pet photo email link", () => {
  it("round-trips the order id and rejects tampering", () => {
    const url = new URL(petPhotoEmailUrl("order-123"));
    const token = url.searchParams.get("t");
    expect(verifyPetPhotoToken(token)).toBe("order-123");
    expect(verifyPetPhotoToken(token!.replace("order-123", "order-999"))).toBeNull();
    expect(verifyPetPhotoToken("order-123")).toBeNull();
  });
});
