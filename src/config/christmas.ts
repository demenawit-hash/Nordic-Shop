/**
 * Christmas & gifting settings. Change the dates and prices here; nothing
 * else needs editing. Dates are calendar days in Finnish time (Europe/Helsinki).
 */
export const christmas = {
  /**
   * The season switch. Between these days (inclusive) the site shows the
   * Christmas banner, the homepage gift section, the Christmas FAQ entries and
   * the festive gift card look. Outside them, all of that is hidden; the code stays.
   */
  season: { start: "2026-11-15", end: "2026-12-31" },
  /** Last day to order for delivery before Christmas Eve. After it, the banner promotes gift cards instead. */
  orderDeadline: "2026-12-15",
};

export const gifting = {
  /** Gift wrap price in cents, added when the customer asks for it at checkout. 0 = free. Use 0 or at least 50 (Stripe's minimum charge). */
  giftWrapPriceCents: 0,
  /** How long a gift card can be redeemed, counted from its purchase. */
  giftCardValidityMonths: 12,
  /** Longest personal message on a gift card or an order's gift note. */
  messageMaxLength: 300,
  /** How far ahead a gift card email can be scheduled. */
  maxScheduleDays: 365,
};

export const TIME_ZONE = "Europe/Helsinki";

/** Today's date in Finland as YYYY-MM-DD. */
export function helsinkiDate(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** True while the Christmas features are switched on. */
export function christmasSeason(now: Date = new Date()): boolean {
  const today = helsinkiDate(now);
  return today >= christmas.season.start && today <= christmas.season.end;
}

/** True until the end of the deadline day (Finnish time). */
export function beforeOrderDeadline(now: Date = new Date()): boolean {
  return helsinkiDate(now) <= christmas.orderDeadline;
}

/** "15.12." in Finnish, "Dec 15" in English. */
export function formatDeadline(locale: string, date: string = christmas.orderDeadline): string {
  const [, m, d] = date.split("-").map(Number);
  if (locale === "fi") return `${d}.${m}.`;
  const month = new Date(Date.UTC(2000, m! - 1, 1)).toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
  return `${month} ${d}`;
}
