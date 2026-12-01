import { site } from "@/config/site";
import { characterAs, deliveryName, variantName } from "@/i18n/catalog";
import { intlLocale } from "@/i18n/routing";
import { translatorFor } from "@/i18n/translator";
import { getEnv } from "@/lib/env";
import { formatPrice } from "@/lib/utils";
import type { EmailMessage } from "./index";

export function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/*
 * Email clients ignore external stylesheets and web fonts, so the layout is
 * table-based with inline styles. The <style> block only adds progressive
 * enhancements (mobile padding, the delivery animation); every email reads
 * fine where it is stripped (Gmail app, Outlook).
 */
export const C = { page: "#f4f1ec", card: "#ffffff", ink: "#2b2118", soft: "#5c4b3c", muted: "#8a7867", line: "#ece4d6", panel: "#faf7f1", gold: "#ff5977", goldDeep: "#b8264a", accent: "#d6335a" };
export const SERIF = "'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif";
export const SANS = "-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

const STYLE = `<style>
@media only screen and (max-width:520px){.ps-pad{padding-left:22px!important;padding-right:22px!important}.ps-h1{font-size:26px!important}.ps-shell{padding:16px 8px!important}}
@keyframes ps-drive{0%{margin-left:0}65%{margin-left:68%}100%{margin-left:68%}}
@keyframes ps-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-1px)}}
@media (prefers-reduced-motion:no-preference){.ps-van{animation:ps-drive 5.5s cubic-bezier(.45,0,.25,1) infinite}.ps-van img{animation:ps-bob .45s ease-in-out infinite}}
</style>`;

export const appUrl = () => getEnv().APP_URL.replace(/\/$/, "");

type LayoutOpts = { locale: string; title: string; preheader: string; body: string; hero?: { src: string; alt: string } | null; eyebrow: string };

export function layout({ locale, title, preheader, body, hero, eyebrow }: LayoutOpts) {
  const env = getEnv();
  const t = translatorFor(locale);
  const heroRow = hero
    ? `<tr><td style="padding:0;line-height:0;font-size:0"><img src="${esc(hero.src)}" width="600" alt="${esc(hero.alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:14px 14px 0 0"></td></tr>
<tr><td style="height:4px;line-height:4px;font-size:0;background:${C.gold};background-image:linear-gradient(90deg,${C.goldDeep},#f3dc9e,${C.goldDeep})">&nbsp;</td></tr>`
    : `<tr><td style="height:4px;line-height:4px;font-size:0;background:${C.gold};border-radius:14px 14px 0 0">&nbsp;</td></tr>`;
  return `<!doctype html>
<html lang="${esc(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${esc(title)}</title>${STYLE}</head>
<body style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page}">
<tr><td align="center" class="ps-shell" style="padding:32px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td align="center" style="padding:0 0 22px">
  <div style="font-family:${SERIF};font-size:28px;font-style:italic;color:${C.ink}">${esc(site.name)}</div>
  <div style="font-family:${SANS};font-size:11px;letter-spacing:4px;text-transform:uppercase;color:${C.goldDeep};padding-top:4px">&#10022;&nbsp; ${esc(site.city)} &nbsp;&#10022;</div>
</td></tr>
<tr><td style="background:${C.card};border-radius:14px;border:1px solid ${C.line};box-shadow:0 18px 40px -24px rgba(43,33,24,0.35)">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${heroRow}
<tr><td class="ps-pad" style="padding:34px 40px 8px">
  <div style="font-family:${SANS};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:${C.goldDeep};font-weight:600">${esc(eyebrow)}</div>
  <h1 class="ps-h1" style="margin:10px 0 0;font-family:${SERIF};font-weight:normal;font-size:30px;line-height:1.2;color:${C.ink}">${esc(title)}</h1>
  <div style="width:56px;height:2px;background:${C.gold};margin:18px 0 4px;line-height:2px;font-size:0">&nbsp;</div>
</td></tr>
<tr><td class="ps-pad" style="padding:8px 40px 36px;font-family:${SANS};font-size:16px;line-height:1.65;color:${C.soft}">${body}</td></tr>
</table></td></tr>
<tr><td align="center" style="padding:26px 24px 8px;font-family:${SANS};font-size:13px;line-height:1.6;color:${C.muted}">
  ${t("email.footer.questions", { email: `<a href="mailto:${esc(env.SUPPORT_EMAIL)}" style="color:${C.goldDeep};text-decoration:none">${esc(env.SUPPORT_EMAIL)}</a>` })}<br>
  <span style="color:#a89886">${esc(t("email.footer.signoff", { name: site.name, city: site.city }))}</span>
</td></tr>
</table></td></tr></table></body></html>`;
}

export function p(html: string) {
  return `<p style="margin:0 0 16px">${html}</p>`;
}

export function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px"><tr>
<td style="border-radius:999px;background:${C.ink}"><a href="${esc(href)}" style="display:inline-block;padding:15px 30px;font-family:${SANS};font-size:15px;font-weight:600;color:#f3e6c8;text-decoration:none;border-radius:999px;border:1px solid ${C.gold}">${esc(label)} &rarr;</a></td>
</tr></table>`;
}

/** A receipt-style panel of label/value rows (values are escaped here). */
export function details(rows: [string, string][]) {
  const tr = rows
    .map(([k, v], i) => {
      const top = i ? `border-top:1px solid ${C.line};` : "";
      return `<tr><td style="padding:12px 18px;font-family:${SANS};font-size:13px;color:${C.muted};${top}">${esc(k)}</td><td align="right" style="padding:12px 18px;font-family:${SANS};font-size:15px;color:${C.ink};font-weight:600;${top}">${esc(v)}</td></tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px;background:${C.panel};border:1px solid ${C.line};border-radius:10px">${tr}</table>`;
}

export function steps(title: string, items: string[]) {
  const li = items
    .map(
      (s, i) =>
        `<tr><td valign="top" style="padding:0 12px 12px 0;width:26px"><div style="width:26px;height:26px;line-height:26px;border-radius:13px;background:${C.ink};color:#f3e6c8;font-family:${SANS};font-size:12px;font-weight:600;text-align:center">${i + 1}</div></td><td style="padding:2px 0 12px;font-family:${SANS};font-size:15px;line-height:1.55;color:${C.soft}">${esc(s)}</td></tr>`,
    )
    .join("");
  return `<h2 style="margin:30px 0 14px;font-family:${SERIF};font-weight:normal;font-size:21px;color:${C.ink}">${esc(title)}</h2><table role="presentation" cellpadding="0" cellspacing="0" border="0">${li}</table>`;
}

/**
 * A small van driving along a dotted route to a house. Static (van at the
 * studio, house at the end of the road) where CSS animation is unsupported;
 * Apple Mail and other WebKit clients animate it unless reduced motion is on.
 */
function deliveryJourney(label: string, from: string, to: string) {
  const app = appUrl();
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:34px 0 0;border-top:1px solid ${C.line}">
<tr><td colspan="2" align="center" style="padding:22px 0 12px;font-family:${SERIF};font-style:italic;font-size:16px;color:${C.soft}">${esc(label)}</td></tr>
<tr>
  <td valign="bottom" style="padding:0;border-bottom:2px dashed ${C.gold}">
    <div style="overflow:hidden;white-space:nowrap;line-height:0;font-size:0"><div class="ps-van" style="display:inline-block;line-height:0"><img src="${app}/email/van.png" width="72" height="42" alt="" style="display:block;border:0;width:72px;height:42px"></div></div>
  </td>
  <td valign="bottom" width="52" style="padding:0 0 0 6px;width:52px;line-height:0;font-size:0"><img src="${app}/email/house.png" width="48" height="42" alt="" style="display:block;border:0;width:48px;height:42px"></td>
</tr>
<tr>
  <td style="padding:8px 0 0;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${C.muted}">${esc(from)}</td>
  <td align="right" style="padding:8px 0 0;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${C.muted};white-space:nowrap">${esc(to)}</td>
</tr></table>`;
}

export function artworkReadyEmail(to: string, opts: { link: string; characterName: string; petName?: string | null }): EmailMessage {
  const who = opts.petName ? esc(opts.petName) : "your pet";
  return {
    to,
    subject: `Your ${opts.characterName} portrait is ready`,
    text: `The ${opts.characterName} portrait of ${opts.petName ?? "your pet"} is ready. See it here: ${opts.link}`,
    html: layout({
      locale: "en",
      eyebrow: "Your portrait is ready",
      title: opts.petName ? `${opts.petName} as ${opts.characterName}` : `Your ${opts.characterName} portrait`,
      preheader: `The ${opts.characterName} portrait of ${opts.petName ?? "your pet"} has been painted. Take a look.`,
      hero: { src: `${appUrl()}/email/banner.jpg`, alt: site.name },
      body:
        p(`Our studio has finished the <strong style="color:${C.ink}">${esc(opts.characterName)}</strong> portrait of ${who}. Open it to see it on a wall, pick a frame colour, and order a museum-quality A3 print.`) +
        button(opts.link, "See your portrait"),
    }),
  };
}

type OrderLike = { orderNumber: number; totalCents: number; currency: string; customerName: string; deliveryMethodCode: string; locale: string };

export type PaymentConfirmation = OrderLike & {
  paidAt: Date;
  petName: string | null;
  character: { slug: string; name: string };
  /** Public URL of the customer's own pet photo; null when it isn't available (the brand banner is used). */
  petPhotoUrl: string | null;
  /** The print size ordered (product variant). */
  size?: { sku: string; name: string } | null;
  giftCardCreditCents?: number;
  isGift?: boolean;
  giftWrap?: boolean;
  giftMessage?: string | null;
};

/** Sent once per order, after the payment provider's verified webhook confirms the payment. */
export function orderConfirmationEmail(to: string, o: PaymentConfirmation): EmailMessage {
  const t = translatorFor(o.locale);
  const loc = intlLocale(o.locale);
  const pickup = o.deliveryMethodCode === "pickup";
  const pet = o.petName ?? t("artwork.yourPet");
  const amount = `${formatPrice(o.totalCents, o.currency, loc)} ${o.currency.toUpperCase()}`;
  const date = new Intl.DateTimeFormat(loc, { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Helsinki" }).format(o.paidAt);
  const portrait = t("email.confirmation.portrait", { pet, characterAs: characterAs(t, o.character.slug, o.character.name) });
  const delivery = deliveryName(t, o.deliveryMethodCode, o.deliveryMethodCode);
  const rows: [string, string][] = [
    [t("email.confirmation.details.order"), `#${o.orderNumber}`],
    ...(o.petName ? [[t("email.confirmation.details.pet"), o.petName] as [string, string]] : []),
    [t("email.confirmation.details.portrait"), portrait],
    ...(o.size ? [[t("email.confirmation.details.size"), variantName(t, o.size.sku, o.size.name)] as [string, string]] : []),
    [t("email.confirmation.details.delivery"), delivery],
    ...(o.giftCardCreditCents ? [[t("email.confirmation.details.giftCard"), `−${formatPrice(o.giftCardCreditCents, o.currency, loc)}`] as [string, string]] : []),
    ...(o.isGift ? [[t("email.confirmation.details.gift"), [o.giftWrap ? t("email.confirmation.details.giftWrapped") : t("email.confirmation.details.giftNotWrapped"), o.giftMessage ? `“${o.giftMessage}”` : ""].filter(Boolean).join(" · ")] as [string, string]] : []),
    [t("email.confirmation.details.paid"), amount],
    [t("email.confirmation.details.date"), date],
  ];
  const next = [t("email.confirmation.next.check"), t("email.confirmation.next.print"), pickup ? t("email.confirmation.next.pickup") : t("email.confirmation.next.delivery")];
  const title = t("email.confirmation.title", { name: o.customerName });
  const intro = t("email.confirmation.intro");

  return {
    to,
    subject: t("email.confirmation.subject", { number: o.orderNumber }),
    text: [
      title,
      "",
      intro,
      "",
      ...rows.map(([k, v]) => `${k}: ${v}`),
      "",
      `${t("email.confirmation.nextTitle")}:`,
      ...next.map((s, i) => `${i + 1}. ${s}`),
      "",
      t("email.footer.questions", { email: getEnv().SUPPORT_EMAIL }),
    ].join("\n"),
    html: layout({
      locale: o.locale,
      eyebrow: t("email.confirmation.eyebrow"),
      title,
      preheader: t("email.confirmation.preheader", { name: o.customerName }),
      hero: { src: o.petPhotoUrl ?? `${appUrl()}/email/banner.jpg`, alt: o.petPhotoUrl ? t("email.confirmation.heroAlt", { pet }) : site.name },
      body:
        p(esc(intro)) +
        details(rows) +
        steps(t("email.confirmation.nextTitle"), next) +
        deliveryJourney(t("email.confirmation.journey"), t("email.confirmation.journeyFrom"), t("email.confirmation.journeyTo")),
    }),
  };
}

export function orderReadyEmail(to: string, order: OrderLike): EmailMessage {
  const t = translatorFor(order.locale);
  const pickup = order.deliveryMethodCode === "pickup";
  const line = pickup ? t("email.ready.pickup") : t("email.ready.delivery");
  return {
    to,
    subject: t("email.ready.subject", { number: order.orderNumber }),
    text: `${t("email.ready.greeting", { name: order.customerName })} ${line}`,
    html: layout({
      locale: order.locale,
      eyebrow: t("email.ready.eyebrow", { number: order.orderNumber }),
      title: t("email.ready.title"),
      preheader: line,
      hero: { src: `${appUrl()}/email/banner.jpg`, alt: site.name },
      body:
        p(`${esc(t("email.ready.greeting", { name: order.customerName }))} ${esc(line)}`) +
        details([
          [t("email.ready.order"), `#${order.orderNumber}`],
          [t("email.ready.status"), pickup ? t("email.ready.statusPickup") : t("email.ready.statusDelivery")],
        ]),
    }),
  };
}

export function adminEmail(to: string, subject: string, lines: string[], link?: string): EmailMessage {
  return {
    to,
    subject: `[Admin] ${subject}`,
    text: [...lines, link ?? ""].join("\n"),
    html: layout({ locale: "en", eyebrow: "Studio admin", title: subject, preheader: lines[0] ?? subject, body: lines.map((l) => p(esc(l))).join("") + (link ? button(link, "Open admin") : "") }),
  };
}
