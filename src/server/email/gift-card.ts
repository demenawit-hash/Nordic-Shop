import { christmasSeason, TIME_ZONE } from "@/config/christmas";
import { site } from "@/config/site";
import { intlLocale } from "@/i18n/routing";
import { translatorFor } from "@/i18n/translator";
import { getEnv } from "@/lib/env";
import { shortSize } from "@/server/gift-cards/pdf";
import { formatPrice } from "@/lib/utils";
import type { EmailAttachment, EmailMessage } from "./index";
import { appUrl, button, C, details, esc, layout, p, SANS, SERIF, steps } from "./templates";

export type GiftCardEmailInput = {
  id: string;
  code: string | null;
  locale: string;
  recipientName: string;
  recipientEmail: string | null;
  buyerName: string;
  message: string | null;
  variantSku: string;
  variant?: { name: string } | null;
  priceCents: number;
  currency: string;
  sendOn: string | null;
  expiresAt: Date | null;
  paidAt: Date | null;
  /** Signed link to download the PDF again. */
  pdfUrl?: string;
};

function dateLong(locale: string, d: Date) {
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "long", timeZone: TIME_ZONE }).format(d);
}
function dayLong(locale: string, ymd: string) {
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${ymd}T12:00:00Z`));
}

/** The card itself, drawn in the email: recipient, message, code and expiry. */
function cardPanel(card: GiftCardEmailInput, festive: boolean) {
  const t = translatorFor(card.locale);
  const size = shortSize(card.variantSku);
  const message = card.message
    ? `<tr><td style="padding:0 26px 6px"><div style="border-left:3px solid ${C.gold};padding:4px 0 4px 14px;font-family:${SERIF};font-style:italic;font-size:18px;line-height:1.5;color:${C.ink}">“${esc(card.message)}”</div><div style="padding:8px 0 0 17px;font-family:${SANS};font-size:13px;color:${C.muted}">— ${esc(card.buyerName)}</div></td></tr>`
    : "";
  const until = card.expiresAt ? esc(t("giftCard.email.validUntil", { date: dateLong(card.locale, card.expiresAt) })) : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 6px;background:#fff8f6;border:2px solid ${C.accent};border-radius:16px">
<tr><td align="center" style="padding:22px 26px 4px;font-family:${SANS};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:${C.goldDeep};font-weight:600">${festive ? "&#127876;&nbsp; " : "&#10022;&nbsp; "}${esc(site.name)}${festive ? " &nbsp;&#127876;" : " &nbsp;&#10022;"}</td></tr>
<tr><td align="center" style="padding:4px 26px 0;font-family:${SERIF};font-style:italic;font-size:40px;line-height:1.1;color:${C.accent}">${esc(t("giftCard.pdf.title"))}</td></tr>
<tr><td align="center" style="padding:8px 26px 18px;font-family:${SERIF};font-size:18px;color:${C.ink}">${esc(t("giftCard.pdf.for", { name: card.recipientName }))}<br><span style="font-family:${SANS};font-size:14px;color:${C.soft}">${esc(t("giftCard.pdf.covers", { size }))}</span></td></tr>
${message}
<tr><td align="center" style="padding:18px 26px 6px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${C.muted}">${esc(t("giftCard.pdf.codeLabel"))}</td></tr>
<tr><td align="center" style="padding:0 26px 8px"><div style="display:inline-block;padding:12px 20px;background:#ffffff;border:1px dashed ${C.accent};border-radius:10px;font-family:'Courier New',Courier,monospace;font-size:22px;font-weight:bold;letter-spacing:2px;color:${C.ink}">${esc(card.code ?? "")}</div></td></tr>
<tr><td align="center" style="padding:0 26px 22px;font-family:${SANS};font-size:12px;color:${C.muted}">${until}</td></tr>
</table>`;
}

function howTo(locale: string) {
  const t = translatorFor(locale);
  return steps(t("giftCard.pdf.howTitle"), [t("giftCard.pdf.step1", { url: appUrl().replace(/^https?:\/\//, "") }), t("giftCard.pdf.step2"), t("giftCard.pdf.step3")]);
}

/**
 * The gift card: to the recipient (on the chosen day) or, as a printable PDF,
 * to the buyer. The PDF is attached in both cases.
 */
export function giftCardEmail(to: string, card: GiftCardEmailInput, audience: "recipient" | "buyer", attachments: EmailAttachment[] = []): EmailMessage {
  const t = translatorFor(card.locale);
  const festive = christmasSeason(card.paidAt ?? new Date());
  const size = shortSize(card.variantSku);
  const createUrl = `${appUrl()}/${card.locale}/create`;
  const k = audience === "recipient" ? "giftCard.email.recipient" : "giftCard.email.buyer";
  const vars = { recipient: card.recipientName, buyer: card.buyerName, size };
  const title = t(`${k}.title`, vars);
  const intro = t(`${k}.intro`, vars);
  const after = audience === "recipient" ? t("giftCard.email.recipient.pdfNote") : t("giftCard.email.buyer.pdfNote", { link: card.pdfUrl ?? appUrl() });
  return {
    to,
    subject: t(`${k}.subject`, vars) + (festive ? " 🎄" : " 🎁"),
    attachments,
    text: [
      title,
      "",
      intro,
      ...(card.message ? ["", `“${card.message}” — ${card.buyerName}`] : []),
      "",
      `${t("giftCard.pdf.codeLabel")}: ${card.code}`,
      ...(card.expiresAt ? [t("giftCard.email.validUntil", { date: dateLong(card.locale, card.expiresAt) })] : []),
      "",
      `${t("giftCard.pdf.howTitle")}:`,
      `1. ${t("giftCard.pdf.step1", { url: appUrl().replace(/^https?:\/\//, "") })}`,
      `2. ${t("giftCard.pdf.step2")}`,
      `3. ${t("giftCard.pdf.step3")}`,
      "",
      createUrl,
      "",
      after,
      "",
      t("email.footer.questions", { email: getEnv().SUPPORT_EMAIL }),
    ].join("\n"),
    html: layout({
      locale: card.locale,
      eyebrow: festive ? t("giftCard.email.festiveEyebrow") : t("giftCard.email.eyebrow"),
      title,
      preheader: intro,
      hero: { src: `${appUrl()}/gift/card.png`, alt: t("giftCard.pdf.title") },
      body: p(esc(intro)) + cardPanel(card, festive) + howTo(card.locale) + button(createUrl, t("giftCard.email.cta")) + p(`<span style="font-size:13px;color:${C.muted}">${esc(after)}</span>`),
    }),
  };
}

/** To the buyer when the card goes straight to the recipient on a chosen day. */
export function giftCardReceiptEmail(to: string, card: GiftCardEmailInput): EmailMessage {
  const t = translatorFor(card.locale);
  const loc = intlLocale(card.locale);
  const size = shortSize(card.variantSku);
  const when = card.sendOn ? dayLong(card.locale, card.sendOn) : "";
  const title = t("giftCard.email.receipt.title", { name: card.buyerName });
  const intro = t("giftCard.email.receipt.intro", { recipient: card.recipientName, email: card.recipientEmail ?? "", date: when });
  const rows: [string, string][] = [
    [t("giftCard.email.receipt.rows.recipient"), `${card.recipientName} · ${card.recipientEmail ?? ""}`],
    [t("giftCard.email.receipt.rows.sendOn"), when],
    [t("giftCard.email.receipt.rows.covers"), size],
    [t("giftCard.email.receipt.rows.paid"), `${formatPrice(card.priceCents, card.currency, loc)} ${card.currency}`],
    [t("giftCard.email.receipt.rows.code"), card.code ?? ""],
  ];
  return {
    to,
    subject: t("giftCard.email.receipt.subject", { recipient: card.recipientName }),
    text: [title, "", intro, "", ...rows.map(([a, b]) => `${a}: ${b}`), "", t("giftCard.email.receipt.codeNote"), "", t("email.footer.questions", { email: getEnv().SUPPORT_EMAIL })].join("\n"),
    html: layout({
      locale: card.locale,
      eyebrow: t("giftCard.email.receipt.eyebrow"),
      title,
      preheader: intro,
      hero: { src: `${appUrl()}/gift/card.png`, alt: t("giftCard.pdf.title") },
      body: p(esc(intro)) + details(rows) + p(`<span style="font-size:13px;color:${C.muted}">${esc(t("giftCard.email.receipt.codeNote"))}</span>`),
    }),
  };
}
