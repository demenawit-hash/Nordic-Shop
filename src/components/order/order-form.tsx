"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { apiErrorMessage } from "@/i18n/catalog";
import { intlLocale } from "@/i18n/routing";
import { getUtm, trackClient } from "@/lib/client/analytics";
import { cn, formatPrice } from "@/lib/utils";
import { computeOrderTotals } from "@/server/orders/pricing";

type Method = { code: string; name: string; description: string; feeCents: number; requiresAddress: boolean };
type Variant = { sku: string; name: string; priceCents: number };

export function OrderForm(props: {
  artworkId: string;
  token: string | null;
  cancelled: boolean;
  previewUrl: string;
  characterName: string;
  petName: string | null;
  product: { name: string; currency: string };
  /** Print sizes, cheapest first. */
  variants: Variant[];
  defaultSku: string;
  methods: Method[];
  /** Gift wrap price from config (cents); the server applies the same value. */
  giftWrapPriceCents: number;
  giftMessageMax: number;
}) {
  const { product, methods, variants } = props;
  const t = useTranslations();
  const locale = useLocale();
  const money = (cents: number) => formatPrice(cents, product.currency, intlLocale(locale));
  // Home delivery is the only option; the server still checks the code against the active methods.
  const selected = methods[0];
  const [sku, setSku] = useState(props.defaultSku);
  const variant = variants.find((v) => v.sku === sku) ?? variants[0]!;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[] | undefined>>({});
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<{ code: string; percentOff: number } | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [cardInput, setCardInput] = useState("");
  const [card, setCard] = useState<{ code: string; variantSku: string; coverCents: number } | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [checkingCard, setCheckingCard] = useState(false);
  const [isGift, setIsGift] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [giftMessage, setGiftMessage] = useState("");
  const [hidePrices, setHidePrices] = useState(false);
  // Same math as the server; the server's total is what gets charged.
  const {
    discountCents: discount,
    giftCardCreditCents: cardCredit,
    giftWrapCents,
    totalCents: total,
  } = computeOrderTotals({
    unitPriceCents: variant.priceCents,
    quantity: 1,
    deliveryFeeCents: selected?.feeCents ?? 0,
    percentOff: promo?.percentOff ?? 0,
    giftCardCoverCents: card?.coverCents ?? 0,
    giftWrapCents: isGift && wrap ? props.giftWrapPriceCents : 0,
  });
  const cardSize = card ? card.variantSku.replace(/^PRINT-/, "") : "";

  async function applyCard() {
    const code = cardInput.trim();
    if (!code) return;
    setCheckingCard(true);
    setCardError(null);
    try {
      const res = await fetch("/api/gift-cards/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setCard({ code: json.code, variantSku: json.variantSku, coverCents: json.coverCents });
        setCardInput("");
        // A card pays for its own size: preselect it (the customer can still pick a larger one and pay the difference).
        if (variants.some((v) => v.sku === json.variantSku)) setSku(json.variantSku);
        trackClient("gift_card_applied", { product: json.variantSku });
      } else setCardError(apiErrorMessage(t, json.code));
    } catch {
      setCardError(t("errors.NETWORK"));
    }
    setCheckingCard(false);
  }

  async function applyPromo() {
    const code = promoInput.trim();
    if (!code) return;
    setCheckingPromo(true);
    setPromoError(null);
    try {
      const res = await fetch("/api/promo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setPromo({ code: json.code, percentOff: json.percentOff });
        setPromoInput("");
        trackClient("promo_applied", { code: json.code });
      } else setPromoError(apiErrorMessage(t, json.code));
    } catch {
      setPromoError(t("errors.NETWORK"));
    }
    setCheckingPromo(false);
  }

  useEffect(() => {
    trackClient("order_form_viewed");
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFields({});
    const f = new FormData(e.currentTarget);
    const str = (k: string) => String(f.get(k) ?? "").trim();
    const body = {
      artworkId: props.artworkId,
      ...(props.token ? { token: props.token } : {}),
      name: str("name"),
      email: str("email"),
      phone: str("phone"),
      deliveryMethod: selected?.code ?? "",
      variantSku: variant.sku,
      address: { line1: str("line1"), ...(str("line2") ? { line2: str("line2") } : {}), postalCode: str("postalCode"), city: str("city"), ...(str("notes") ? { notes: str("notes") } : {}) },
      ...(promo ? { promoCode: promo.code } : {}),
      ...(card ? { giftCardCode: card.code } : {}),
      ...(isGift ? { gift: { wrap, hidePrices, ...(giftMessage.trim() ? { message: giftMessage.trim() } : {}) } } : {}),
      utm: getUtm(),
      // Only used for the Stripe Checkout language and line-item names.
      locale,
    };
    try {
      const res = await fetch("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const fieldErrors = (json.fields ?? {}) as Record<string, string[] | undefined>;
        setError(fieldErrors.address ? t("order.fieldErrors.address") : apiErrorMessage(t, json.code));
        setFields(fieldErrors);
        // The code stopped working since it was applied (used up, expired): drop it so the shown total is right.
        if (json.code === "PROMO_INVALID") setPromo(null);
        if (typeof json.code === "string" && json.code.startsWith("GIFT_CARD_")) setCard(null);
        setSubmitting(false);
        return;
      }
      trackClient("checkout_started", { price: total / 100, product: variant.sku });
      window.location.assign(json.url);
    } catch {
      setError(t("errors.NETWORK"));
      setSubmitting(false);
    }
  }

  // Field messages come from the client in the visitor's language; the API only says which fields are invalid.
  const err = (k: "name" | "email" | "phone") => (fields[k]?.length ? t(`order.fieldErrors.${k}`) : undefined);

  return (
    // Mobile stacks size, summary, then the form, so the price shown in the summary is explained by the
    // size picker right above it. On desktop the picker sits between the title and the form.
    <div className="grid gap-8 md:grid-cols-[1fr_1.15fr] md:gap-x-10">
      <fieldset className="md:col-start-1 md:row-start-2">
        <legend className="mb-3 font-serif text-xl font-semibold">{t("order.size")}</legend>
        <div className="grid grid-cols-2 gap-3">
          {variants.map((v) => (
            <label key={v.sku} className={cn("flex cursor-pointer flex-col gap-1 rounded-2xl border-2 bg-surface p-4 shadow-[var(--shadow-card)] transition", sku === v.sku ? "border-accent" : "border-transparent ring-1 ring-line hover:ring-ink-soft")}>
              <input type="radio" name="variant" value={v.sku} checked={sku === v.sku} onChange={() => setSku(v.sku)} className="sr-only" />
              <span className="font-medium">{v.name}</span>
              <span className="font-serif text-xl">{money(v.priceCents)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <aside className="md:col-start-2 md:row-span-3 md:row-start-1">
        <div className="rounded-[var(--radius-card)] border border-line bg-surface/70 p-5 md:sticky md:top-20">
          <div className="flex gap-4">
            <img src={props.previewUrl} alt={t("order.yourPortrait")} className="w-24 rounded-md shadow-[var(--shadow-frame)]" />
            <div>
              <p className="font-medium">{product.name}</p>
              <p className="text-sm text-ink-soft">{variant.name}</p>
              <p className="mt-1 text-sm text-ink-soft">
                {props.petName ? t("order.petAs", { pet: props.petName, character: props.characterName }) : props.characterName}
              </p>
            </div>
          </div>
          <dl className="mt-5 space-y-2 border-t border-line pt-4 text-sm">
            <div className="flex justify-between">
              <dt>{t("order.print")}</dt>
              <dd>{money(variant.priceCents)}</dd>
            </div>
            {promo && (
              <div className="flex justify-between text-success">
                <dt>{t("order.promoDiscount", { code: promo.code, percent: promo.percentOff })}</dt>
                <dd>−{money(discount)}</dd>
              </div>
            )}
            {card && (
              <div className="flex justify-between text-success">
                <dt>{t("order.giftCardCredit", { size: cardSize })}</dt>
                <dd>−{money(cardCredit)}</dd>
              </div>
            )}
            {isGift && wrap && (
              <div className="flex justify-between">
                <dt>{t("order.giftWrap")}</dt>
                <dd>{giftWrapCents > 0 ? money(giftWrapCents) : t("order.free")}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt>{selected?.name ?? t("order.delivery")}</dt>
              <dd>{selected && selected.feeCents > 0 ? money(selected.feeCents) : t("order.free")}</dd>
            </div>
            <div className="flex justify-between border-t border-line pt-3 text-base font-semibold">
              <dt>{t("order.total")}</dt>
              <dd>{money(total)}</dd>
            </div>
          </dl>
          <div className="mt-4 border-t border-line pt-4">
            {promo ? (
              <p className="flex items-center justify-between gap-3 text-sm">
                <span>{t("order.promoApplied", { code: promo.code })}</span>
                <button type="button" className="text-ink-soft underline hover:text-ink" onClick={() => setPromo(null)}>
                  {t("order.promoRemove")}
                </button>
              </p>
            ) : card ? (
              <p className="text-xs text-muted">{t("order.giftCardOrPromo")}</p>
            ) : (
              <>
                <Label htmlFor="promoCode">{t("order.promoLabel")}</Label>
                <div className="flex gap-2">
                  <Input
                    id="promoCode"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void applyPromo();
                      }
                    }}
                    autoComplete="off"
                    autoCapitalize="characters"
                    maxLength={40}
                    className="uppercase"
                    aria-invalid={!!promoError}
                  />
                  <Button type="button" variant="secondary" loading={checkingPromo} disabled={!promoInput.trim()} onClick={applyPromo} className="h-12 shrink-0">
                    {t("order.promoApply")}
                  </Button>
                </div>
                <FieldError>{promoError}</FieldError>
              </>
            )}
          </div>
          <div className="mt-4 border-t border-line pt-4">
            {card ? (
              <div className="text-sm">
                <p className="flex items-center justify-between gap-3">
                  <span>{t("order.giftCardApplied", { code: card.code })}</span>
                  <button type="button" className="text-ink-soft underline hover:text-ink" onClick={() => setCard(null)}>
                    {t("order.giftCardRemove")}
                  </button>
                </p>
                {card.coverCents < variant.priceCents && <p className="mt-1.5 text-xs text-ink-soft">{t("order.giftCardHint", { size: cardSize })}</p>}
              </div>
            ) : promo ? (
              <p className="text-xs text-muted">{t("order.giftCardOrPromo")}</p>
            ) : (
              <>
                <Label htmlFor="giftCardCode">{t("order.giftCardLabel")}</Label>
                <div className="flex gap-2">
                  <Input
                    id="giftCardCode"
                    value={cardInput}
                    onChange={(e) => setCardInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void applyCard();
                      }
                    }}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={40}
                    placeholder="NORD-XXXX-XXXX-XXXX"
                    className="uppercase"
                    aria-invalid={!!cardError}
                  />
                  <Button type="button" variant="secondary" loading={checkingCard} disabled={!cardInput.trim()} onClick={applyCard} className="h-12 shrink-0">
                    {t("order.giftCardApply")}
                  </Button>
                </div>
                <FieldError>{cardError}</FieldError>
              </>
            )}
          </div>
          <p className="mt-3 text-xs text-muted">{t("order.vatNote")}</p>
        </div>
      </aside>

      <div className="md:col-start-1 md:row-start-1">
        <h1 className="text-4xl leading-[1.05] sm:text-5xl">{t("order.title")}</h1>
        {props.cancelled && <Alert className="mt-4">{t("order.cancelled")}</Alert>}
      </div>

      <form onSubmit={onSubmit} noValidate className="md:col-start-1 md:row-start-3">
        <fieldset className="space-y-4">
          <legend className="mb-2 font-serif text-xl font-semibold">{t("order.yourDetails")}</legend>
          <div>
            <Label htmlFor="name">{t("order.fullName")}</Label>
            <Input id="name" name="name" autoComplete="name" required aria-invalid={!!err("name")} />
            <FieldError>{err("name")}</FieldError>
          </div>
          <div>
            <Label htmlFor="email">{t("order.email")}</Label>
            <Input id="email" name="email" type="email" inputMode="email" autoComplete="email" required aria-invalid={!!err("email")} />
            <FieldError>{err("email")}</FieldError>
          </div>
          <div>
            <Label htmlFor="phone">{t("order.phone")}</Label>
            <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder={t("order.phonePlaceholder")} aria-invalid={!!err("phone")} />
            <FieldError>{err("phone")}</FieldError>
            <p className="mt-1 text-xs text-muted">{t("order.phoneHint")}</p>
          </div>
        </fieldset>

        <fieldset className="mt-8 space-y-4">
          <legend className="mb-2 font-serif text-xl font-semibold">{t("order.deliveryAddress")}</legend>
          {selected && (
            <div className="rounded-2xl bg-blush/60 p-4 ring-1 ring-line">
              <span className="flex items-center gap-2 font-medium">
                {selected.name}
                <span className="text-sm font-normal text-ink-soft">{selected.feeCents > 0 ? money(selected.feeCents) : t("order.free")}</span>
              </span>
              <span className="block text-sm text-ink-soft">{selected.description}</span>
            </div>
          )}
          <div>
            <Label htmlFor="line1">{t("order.street")}</Label>
            <Input id="line1" name="line1" autoComplete="shipping address-line1" required minLength={3} maxLength={200} aria-invalid={!!fields.address} />
          </div>
          <div>
            <Label htmlFor="line2">{t("order.line2")}</Label>
            <Input id="line2" name="line2" autoComplete="shipping address-line2" maxLength={200} />
          </div>
          <div className="grid grid-cols-[1fr_1.4fr] gap-3">
            <div>
              <Label htmlFor="postalCode">{t("order.postalCode")}</Label>
              <Input id="postalCode" name="postalCode" inputMode="numeric" autoComplete="shipping postal-code" required maxLength={6} placeholder="40100" aria-invalid={!!fields.address} />
            </div>
            <div>
              <Label htmlFor="city">{t("order.city")}</Label>
              <Input id="city" name="city" autoComplete="shipping address-level2" required maxLength={100} defaultValue="Jyväskylä" aria-invalid={!!fields.address} />
            </div>
          </div>
          <div>
            <Label htmlFor="country">{t("order.country")}</Label>
            <Input id="country" value={t("order.countryFinland")} readOnly disabled className="opacity-70" />
          </div>
          <div>
            <Label htmlFor="notes">{t("order.notes")}</Label>
            <Textarea id="notes" name="notes" rows={2} maxLength={500} placeholder={t("order.notesPlaceholder")} />
          </div>
          <p className="text-xs text-muted">{t("order.deliveryAreaNote")}</p>
        </fieldset>

        <fieldset className="mt-8">
          <legend className="sr-only">{t("order.isGift")}</legend>
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-surface p-4 shadow-[var(--shadow-card)] ring-1 ring-line">
            <input type="checkbox" checked={isGift} onChange={(e) => setIsGift(e.target.checked)} className="mt-1 size-4 accent-[var(--color-accent)]" />
            <span>
              <span className="block font-medium">
                <span aria-hidden>🎁 </span>
                {t("order.isGift")}
              </span>
              <span className="block text-sm text-ink-soft">{t("order.isGiftHint")}</span>
            </span>
          </label>
          {isGift && (
            <div className="mt-3 space-y-4 rounded-2xl bg-blush/50 p-4 ring-1 ring-line">
              <label className="flex cursor-pointer items-center gap-3">
                <input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
                <span className="font-medium">{t("order.giftWrap")}</span>
                <span className="text-sm text-ink-soft">{props.giftWrapPriceCents > 0 ? t("order.giftWrapPrice", { price: money(props.giftWrapPriceCents) }) : t("order.free")}</span>
              </label>
              <div>
                <Label htmlFor="giftMessage">{t("order.giftMessage")}</Label>
                <Textarea id="giftMessage" rows={3} maxLength={props.giftMessageMax} value={giftMessage} onChange={(e) => setGiftMessage(e.target.value)} placeholder={t("order.giftMessagePlaceholder")} />
                <p className="mt-1 flex justify-between gap-3 text-xs text-muted">
                  <span>{t("order.giftMessageHint")}</span>
                  <span aria-hidden>
                    {giftMessage.length}/{props.giftMessageMax}
                  </span>
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-3">
                <input type="checkbox" checked={hidePrices} onChange={(e) => setHidePrices(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
                <span className="font-medium">{t("order.hidePrices")}</span>
              </label>
            </div>
          )}
        </fieldset>

        {error && (
          <Alert tone="danger" className="mt-6">
            {error}
          </Alert>
        )}

        <Button type="submit" size="lg" className="mt-8 w-full" loading={submitting}>
          {total === 0 ? t("order.submitFree") : t("order.submit", { total: money(total) })}
        </Button>
        <p className="mt-3 text-center text-xs text-muted">
          {t("order.returnsNote")}
        </p>
      </form>
    </div>
  );
}
