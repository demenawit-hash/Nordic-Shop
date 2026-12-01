"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { apiErrorMessage } from "@/i18n/catalog";
import { intlLocale } from "@/i18n/routing";
import { trackClient } from "@/lib/client/analytics";
import { cn, formatPrice } from "@/lib/utils";

type Option = { sku: string; size: string; priceCents: number; currency: string };
type Field = "buyerName" | "buyerEmail" | "recipientName" | "recipientEmail" | "sendOn";

/** Gift card purchase. The server re-reads the price and validates everything; this only collects the details. */
export function GiftCardForm(props: { options: Option[]; defaultSku: string; today: string; maxDate: string; messageMax: number; validityMonths: number }) {
  const t = useTranslations();
  const locale = useLocale();
  const [sku, setSku] = useState(props.defaultSku);
  const [delivery, setDelivery] = useState<"recipient_email" | "buyer_pdf">("recipient_email");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Partial<Record<Field, boolean>>>({});
  const option = props.options.find((o) => o.sku === sku) ?? props.options[0];
  const money = (o: Option) => formatPrice(o.priceCents, o.currency, intlLocale(locale));
  const fieldError = (k: Field) => (fields[k] ? t(`giftCard.page.fieldErrors.${k}`) : undefined);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!option) return;
    const f = new FormData(e.currentTarget);
    const str = (k: string) => String(f.get(k) ?? "").trim();
    const body = {
      variantSku: option.sku,
      buyerName: str("buyerName"),
      buyerEmail: str("buyerEmail"),
      recipientName: str("recipientName"),
      ...(message.trim() ? { message: message.trim() } : {}),
      delivery,
      ...(delivery === "recipient_email" ? { recipientEmail: str("recipientEmail"), sendOn: str("sendOn") } : {}),
      locale,
    };
    // Quick checks so people see mistakes before the round trip; the server checks the same.
    const local: Partial<Record<Field, boolean>> = {
      buyerName: body.buyerName.length < 2,
      buyerEmail: !/^\S+@\S+\.\S+$/.test(body.buyerEmail),
      recipientName: body.recipientName.length < 2,
      ...(delivery === "recipient_email"
        ? { recipientEmail: !/^\S+@\S+\.\S+$/.test(str("recipientEmail")), sendOn: !str("sendOn") || str("sendOn") < props.today }
        : {}),
    };
    if (Object.values(local).some(Boolean)) {
      setFields(local);
      return;
    }
    setSubmitting(true);
    setError(null);
    setFields({});
    try {
      const res = await fetch("/api/gift-cards", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const fe = (json.fields ?? {}) as Record<string, unknown>;
        setFields(Object.fromEntries(Object.keys(fe).map((k) => [k, true])) as Partial<Record<Field, boolean>>);
        setError(json.code === "VALIDATION" && Object.keys(fe).length ? null : apiErrorMessage(t, json.code));
        if (json.code === "GIFT_CARD_BAD_DATE") setFields({ sendOn: true });
        setSubmitting(false);
        return;
      }
      trackClient("gift_card_checkout_started", { product: option.sku, price: option.priceCents / 100 });
      window.location.assign(json.url);
    } catch {
      setError(t("errors.NETWORK"));
      setSubmitting(false);
    }
  }

  const radio = (active: boolean) =>
    cn("flex cursor-pointer gap-3 rounded-2xl border-2 bg-surface p-4 shadow-[var(--shadow-card)] transition", active ? "border-accent" : "border-transparent ring-1 ring-line hover:ring-ink-soft");

  return (
    <form onSubmit={onSubmit} noValidate className="rounded-[var(--radius-card)] border border-line bg-surface/80 p-5 shadow-[var(--shadow-card)] sm:p-7">
      <fieldset>
        <legend className="mb-3 font-serif text-xl font-semibold">{t("giftCard.page.sizeLegend")}</legend>
        <div className="grid grid-cols-2 gap-3">
          {props.options.map((o) => (
            <label key={o.sku} className={cn(radio(sku === o.sku), "flex-col gap-1")}>
              <input type="radio" name="variant" value={o.sku} checked={sku === o.sku} onChange={() => setSku(o.sku)} className="sr-only" />
              <span className="font-medium">{t("giftCard.page.sizeOption", { size: o.size })}</span>
              <span className="font-serif text-xl">{money(o)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-8 space-y-4">
        <legend className="mb-2 font-serif text-xl font-semibold">{t("giftCard.page.recipientLegend")}</legend>
        <div>
          <Label htmlFor="recipientName">{t("giftCard.page.recipientName")}</Label>
          <Input id="recipientName" name="recipientName" maxLength={100} autoComplete="off" aria-invalid={!!fieldError("recipientName")} />
          <FieldError>{fieldError("recipientName")}</FieldError>
        </div>
        <div>
          <Label htmlFor="message">{t("giftCard.page.message")}</Label>
          <Textarea id="message" name="message" rows={3} maxLength={props.messageMax} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("giftCard.page.messagePlaceholder")} />
          <p className="mt-1 flex justify-between gap-3 text-xs text-muted">
            <span>{t("giftCard.page.messageHint", { max: props.messageMax })}</span>
            <span aria-hidden>
              {message.length}/{props.messageMax}
            </span>
          </p>
        </div>
      </fieldset>

      <fieldset className="mt-8 space-y-3">
        <legend className="mb-2 font-serif text-xl font-semibold">{t("giftCard.page.deliveryLegend")}</legend>
        {(["recipient_email", "buyer_pdf"] as const).map((d) => (
          <label key={d} className={radio(delivery === d)}>
            <input type="radio" name="delivery" value={d} checked={delivery === d} onChange={() => setDelivery(d)} className="mt-1 accent-[var(--color-accent)]" />
            <span>
              <span className="block font-medium">{t(d === "recipient_email" ? "giftCard.page.deliveryRecipient" : "giftCard.page.deliveryBuyer")}</span>
              <span className="block text-sm text-ink-soft">{t(d === "recipient_email" ? "giftCard.page.deliveryRecipientHint" : "giftCard.page.deliveryBuyerHint")}</span>
            </span>
          </label>
        ))}
        {delivery === "recipient_email" && (
          <div className="grid gap-4 pt-2 sm:grid-cols-[1.4fr_1fr]">
            <div>
              <Label htmlFor="recipientEmail">{t("giftCard.page.recipientEmail")}</Label>
              <Input id="recipientEmail" name="recipientEmail" type="email" inputMode="email" maxLength={200} autoComplete="off" aria-invalid={!!fieldError("recipientEmail")} />
              <FieldError>{fieldError("recipientEmail")}</FieldError>
            </div>
            <div>
              <Label htmlFor="sendOn">{t("giftCard.page.sendOn")}</Label>
              <Input id="sendOn" name="sendOn" type="date" defaultValue={props.today} min={props.today} max={props.maxDate} aria-invalid={!!fieldError("sendOn")} />
              <FieldError>{fieldError("sendOn")}</FieldError>
            </div>
          </div>
        )}
      </fieldset>

      <fieldset className="mt-8 space-y-4">
        <legend className="mb-2 font-serif text-xl font-semibold">{t("giftCard.page.buyerLegend")}</legend>
        <div>
          <Label htmlFor="buyerName">{t("giftCard.page.buyerName")}</Label>
          <Input id="buyerName" name="buyerName" autoComplete="name" maxLength={100} aria-invalid={!!fieldError("buyerName")} />
          <FieldError>{fieldError("buyerName")}</FieldError>
        </div>
        <div>
          <Label htmlFor="buyerEmail">{t("giftCard.page.buyerEmail")}</Label>
          <Input id="buyerEmail" name="buyerEmail" type="email" inputMode="email" autoComplete="email" maxLength={200} aria-invalid={!!fieldError("buyerEmail")} />
          <FieldError>{fieldError("buyerEmail")}</FieldError>
          <p className="mt-1 text-xs text-muted">{t("giftCard.page.buyerEmailHint")}</p>
        </div>
      </fieldset>

      {error && (
        <Alert tone="danger" className="mt-6">
          {error}
        </Alert>
      )}
      <Button type="submit" size="lg" className="mt-8 w-full" loading={submitting} disabled={!option}>
        {option ? t("giftCard.page.submit", { price: money(option) }) : "…"}
      </Button>
      <p className="mt-3 text-center text-xs text-muted">{t("giftCard.page.secure", { months: props.validityMonths })}</p>
    </form>
  );
}
