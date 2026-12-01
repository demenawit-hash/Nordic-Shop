import { degrees, PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { christmasSeason, TIME_ZONE } from "@/config/christmas";
import { site } from "@/config/site";
import { intlLocale } from "@/i18n/routing";
import { translatorFor } from "@/i18n/translator";
import { getEnv } from "@/lib/env";
import { LOGO_PNG_BASE64 } from "./logo";

/** "PRINT-A4" → "A4". */
export const shortSize = (sku: string) => sku.replace(/^PRINT-/, "");

/** The fields of a paid gift card the PDF needs. */
export type GiftCardPdfInput = {
  code: string | null;
  locale: string;
  recipientName: string;
  buyerName: string;
  message: string | null;
  variantSku: string;
  variant?: { name: string } | null;
  expiresAt: Date | null;
  paidAt: Date | null;
};

const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
// The site's palette (globals.css).
const INK = hex("#1c1417");
const SOFT = hex("#5e4e54");
const MUTED = hex("#8a7279");
const PINK = hex("#ff5977");
const PINK_STRONG = hex("#d6335a");
const DEEP = hex("#b8264a");
const CREAM = hex("#fff8f6");
const BLUSH = hex("#ffe9ed");
const LINE = hex("#f0d9de");
const GOLD = hex("#e9a23b");

/** The standard PDF fonts only cover Latin-1 (plus a few extras); anything else is dropped rather than failing. */
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const pdfSafe = (s: string) =>
  [...s.normalize("NFC")]
    .map((c) => (c === "\n" || c === "\t" ? " " : c))
    .filter((c) => (c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) <= 0xff) || WIN_ANSI_EXTRA.includes(c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();

function wrap(text: string, font: PDFFont, size: number, width: number, maxLines: number) {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= width) line = next;
    else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1]!.replace(/\s*\S*$/, "")}…`;
  }
  return lines;
}

function centered(page: PDFPage, text: string, font: PDFFont, size: number, y: number, color: RGB, cx: number) {
  page.drawText(text, { x: cx - font.widthOfTextAtSize(text, size) / 2, y, size, font, color });
}

function star(page: PDFPage, x: number, y: number, r: number, color: RGB) {
  // A four-point sparkle, like the ✦ used across the site.
  page.drawSvgPath(`M 0 ${-r} Q ${r * 0.18} ${-r * 0.18} ${r} 0 Q ${r * 0.18} ${r * 0.18} 0 ${r} Q ${-r * 0.18} ${r * 0.18} ${-r} 0 Q ${-r * 0.18} ${-r * 0.18} 0 ${-r} Z`, { x, y, color });
}

function holly(page: PDFPage, x: number, y: number, s: number, flip = false) {
  const d = flip ? -1 : 1;
  const leaf = `M 0 0 C ${10 * s} ${-6 * s} ${22 * s} ${-4 * s} ${30 * s} ${4 * s} C ${22 * s} ${2 * s} ${10 * s} ${8 * s} 0 0 Z`;
  page.drawSvgPath(leaf, { x, y, color: hex("#2e7d5b"), rotate: degrees(d * 20) });
  page.drawSvgPath(leaf, { x, y, color: hex("#3c9a6f"), rotate: degrees(d * 150) });
  for (const [dx, dy] of [
    [0, 0],
    [5 * s, -4 * s],
    [-4 * s, -5 * s],
  ] as const)
    page.drawCircle({ x: x + d * dx, y: y + dy, size: 3.6 * s, color: PINK_STRONG });
}

/** A5 landscape gift card in the site's style; festive while the Christmas season is on. */
export async function giftCardPdf(card: GiftCardPdfInput): Promise<Uint8Array> {
  const t = translatorFor(card.locale);
  const loc = intlLocale(card.locale);
  const festive = christmasSeason(card.paidAt ?? new Date());
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`${t("giftCard.pdf.title")} · ${site.name}`));
  doc.setAuthor(site.name);
  doc.setCreator(site.name);
  const W = 595.28;
  const H = 419.53;
  const page = doc.addPage([W, H]);
  const serif = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const serifBold = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.CourierBold);
  const logo = await doc.embedPng(Buffer.from(LOGO_PNG_BASE64, "base64"));

  // Paper, then a pink frame with a thin inner rule.
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: CREAM });
  page.drawRectangle({ x: 14, y: 14, width: W - 28, height: H - 28, borderColor: PINK_STRONG, borderWidth: 3 });
  page.drawRectangle({ x: 22, y: 22, width: W - 44, height: H - 44, borderColor: LINE, borderWidth: 1 });

  // Left panel: brand, title, recipient and message. Right panel: code and how to use it.
  const split = 330;
  page.drawRectangle({ x: split, y: 22, width: W - 22 - split, height: H - 44, color: BLUSH });

  if (festive) {
    holly(page, 46, H - 46, 1);
    holly(page, split - 24, 46, 1, true);
    for (const [x, y, r] of [
      [split + 26, H - 44, 5],
      [W - 44, H - 70, 7],
      [W - 70, 52, 4],
      [split + 40, 64, 6],
      [W - 40, H / 2, 3.5],
    ] as const)
      star(page, x, y, r, GOLD);
  }

  const lx = 48;
  const lw = split - lx - 30;
  page.drawImage(logo, { x: lx, y: H - 98, width: 40, height: 40 });
  page.drawText(site.name, { x: lx + 48, y: H - 76, size: 17, font: serifBold, color: INK });
  page.drawText(pdfSafe(festive ? t("giftCard.pdf.festiveEyebrow") : t("giftCard.pdf.eyebrow")).toUpperCase(), { x: lx + 48, y: H - 92, size: 7.5, font: sansBold, color: DEEP });

  page.drawText(pdfSafe(t("giftCard.pdf.title")), { x: lx, y: H - 160, size: 46, font: serif, color: PINK_STRONG });
  page.drawText(pdfSafe(t("giftCard.pdf.for", { name: card.recipientName })), { x: lx, y: H - 192, size: 15, font: serif, color: INK });
  const size = shortSize(card.variantSku);
  const what = wrap(pdfSafe(t("giftCard.pdf.covers", { size })), sans, 10.5, lw, 2);
  what.forEach((l, i) => page.drawText(l, { x: lx, y: H - 214 - i * 14, size: 10.5, font: sans, color: SOFT }));

  let y = H - 214 - what.length * 14 - 14;
  if (card.message) {
    page.drawRectangle({ x: lx, y: y - 66, width: 2, height: 70, color: PINK });
    const msg = wrap(pdfSafe(`“${card.message}”`), serif, 12, lw - 14, 5);
    msg.forEach((l, i) => page.drawText(l, { x: lx + 12, y: y - 8 - i * 15, size: 12, font: serif, color: INK }));
    y -= Math.max(70, msg.length * 15 + 8) + 8;
  }
  page.drawText(pdfSafe(t("giftCard.pdf.from", { name: card.buyerName })), { x: lx, y: Math.max(y, 52), size: 11, font: serif, color: SOFT });

  // Code panel.
  const cx = split + (W - 22 - split) / 2;
  centered(page, pdfSafe(t("giftCard.pdf.codeLabel")).toUpperCase(), sansBold, 8, H - 74, DEEP, cx);
  const code = card.code ?? "";
  const codeSize = Math.min(19, (W - 22 - split - 36) / (mono.widthOfTextAtSize(code, 1) || 1));
  page.drawRectangle({ x: split + 16, y: H - 120, width: W - 22 - split - 32, height: 36, color: rgb(1, 1, 1), borderColor: PINK_STRONG, borderWidth: 1.2 });
  centered(page, code, mono, codeSize, H - 108, INK, cx);
  if (card.expiresAt) {
    const until = new Intl.DateTimeFormat(loc, { dateStyle: "long", timeZone: TIME_ZONE }).format(card.expiresAt);
    centered(page, pdfSafe(t("giftCard.pdf.validUntil", { date: until })), sans, 8.5, H - 136, SOFT, cx);
  }
  centered(page, pdfSafe(t("giftCard.pdf.howTitle")), serifBold, 13, H - 168, INK, cx);
  const host = getEnv().APP_URL.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const steps = [t("giftCard.pdf.step1", { url: host }), t("giftCard.pdf.step2"), t("giftCard.pdf.step3")];
  let sy = H - 190;
  steps.forEach((s, i) => {
    page.drawCircle({ x: split + 26, y: sy + 3, size: 7, color: PINK_STRONG });
    centered(page, String(i + 1), sansBold, 8, sy, rgb(1, 1, 1), split + 26);
    const lines = wrap(pdfSafe(s), sans, 9, W - 22 - split - 56, 3);
    lines.forEach((l, j) => page.drawText(l, { x: split + 40, y: sy - j * 11.5, size: 9, font: sans, color: INK }));
    sy -= lines.length * 11.5 + 9;
  });
  centered(page, host, sansBold, 11, 58, DEEP, cx);
  centered(page, pdfSafe(t("giftCard.pdf.delivery", { city: site.city })), sans, 7.5, 44, MUTED, cx);

  return doc.save();
}
