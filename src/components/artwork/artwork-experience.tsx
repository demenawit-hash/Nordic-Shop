"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { buttonClasses, Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { apiErrorMessage, characterAs, characterName, productDescription, productName, variantName } from "@/i18n/catalog";
import { Link } from "@/i18n/navigation";
import { intlLocale } from "@/i18n/routing";
import { trackClient } from "@/lib/client/analytics";
import { STAGES, type PublicArtworkStage } from "@/lib/messages";
import { site } from "@/config/site";
import { cn, formatPrice } from "@/lib/utils";
import { CreationsGallery, type Creation, type Usage } from "./creations-gallery";
import { ArtworkShowcase } from "./artwork-showcase";
import { PaintingStage } from "./painting-stage";

type View = {
  id: string;
  status: PublicArtworkStage;
  character: { slug: string; name: string };
  characterImage: string | null;
  petName: string | null;
  petPhotoUrl: string | null;
  previewUrl: string | null;
  shareToken: string | null;
  hasEmail: boolean;
  createdAt: string;
};
type Product = { slug: string; name: string; description: string; priceCents: number; currency: string; variants: { sku: string; name: string; priceCents: number }[] };

/** Rotating "studio at work" lines shown over the painting animation (messages: artwork.paintingTips). */
const PAINTING_TIPS = ["sketch", "palette", "fur", "costume", "gold", "light", "varnish"] as const;

const IN_PROGRESS: PublicArtworkStage[] = ["queued", "generating", "evaluating", "finalizing"];

function EmailCapture({ artworkId, done, label }: { artworkId: string; done: boolean; label: string }) {
  const t = useTranslations();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">(done ? "saved" : "idle");
  const [msg, setMsg] = useState<string | null>(null);
  if (state === "saved") return <Alert tone="success">{t("artwork.emailSaved")}</Alert>;
  return (
    <form
      className="rounded-2xl border border-line bg-surface/70 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setState("saving");
        const res = await fetch(`/api/artworks/${artworkId}/notify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) }).catch(() => null);
        const json = ((await res?.json().catch(() => ({}))) ?? {}) as { code?: string };
        if (res?.ok) setState("saved");
        else {
          setState("error");
          setMsg(!res ? t("errors.NETWORK") : json.code === "VALIDATION" ? t("artwork.emailInvalid") : apiErrorMessage(t, json.code));
        }
      }}
    >
      <Label htmlFor="notify-email">{label}</Label>
      <div className="flex gap-2">
        <Input id="notify-email" type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("artwork.emailPlaceholder")} />
        <Button type="submit" variant="secondary" loading={state === "saving"} className="h-12 shrink-0">
          {t("artwork.emailSend")}
        </Button>
      </div>
      {msg && <p className="mt-2 text-sm text-danger">{msg}</p>}
    </form>
  );
}

function Progress({ view }: { view: View }) {
  const { status, createdAt: startedAt } = view;
  const t = useTranslations("artwork");
  const tr = useTranslations();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const idx = Math.max(0, STAGES.findIndex((s) => s.key === status));
  const elapsedMs = now - new Date(startedAt).getTime();
  const tip = Math.max(0, Math.floor(elapsedMs / 4000)) % PAINTING_TIPS.length;
  const elapsed = Math.max(0, Math.round((now - new Date(startedAt).getTime()) / 1000));
  const reassurance =
    elapsed < 45 ? t("reassureShort") : elapsed < 120 ? t("reassureMedium") : t("reassureLong");

  return (
    <div className="mx-auto max-w-md text-center" aria-live="polite">
      <div className="mx-auto w-72 sm:w-80">
        <PaintingStage
          key={view.id}
          petPhotoUrl={view.petPhotoUrl}
          petLabel={view.petName || t("yourPet")}
          characterImage={view.characterImage}
          characterLabel={characterName(tr, view.character.slug, view.character.name)}
        >
          <p key={tip} className="absolute inset-x-5 top-5 z-10 animate-[fade-up_0.6s_ease-out] text-center font-serif text-sm italic text-[#f3e6c8]/90">
            {t(`paintingTips.${PAINTING_TIPS[tip]}`)}
          </p>
          <div className="absolute inset-x-8 bottom-7 z-10 h-1 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gold shadow-[0_0_12px_rgba(217,184,106,0.8)] transition-all duration-700" style={{ width: `${((idx + 1) / (STAGES.length + 1)) * 100}%` }} />
          </div>
        </PaintingStage>
      </div>
      <h1 className="mt-8 text-3xl">{t("creatingTitle")}</h1>
      <ul className="mx-auto mt-6 w-fit space-y-2.5 text-left">
        {STAGES.map((s, i) => (
          <li key={s.key} className={cn("flex items-center gap-3", i > idx && "text-muted")}>
            <span
              className={cn(
                "grid size-5 place-items-center rounded-full text-[11px]",
                i < idx ? "bg-success text-paper" : i === idx ? "border-2 border-accent" : "border border-line",
              )}
              aria-hidden
            >
              {i < idx ? "✓" : i === idx ? <span className="size-2 animate-pulse rounded-full bg-accent" /> : ""}
            </span>
            <span className={cn(i === idx && "font-medium")}>{t(`stages.${s.key}`)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm text-ink-soft">
        {reassurance} {t("keepOpen")}
      </p>
    </div>
  );
}

function viewFromCreation(c: Creation, base: View): View {
  const same = c.id === base.id;
  return {
    ...base,
    id: c.id,
    status: c.status,
    character: c.character,
    characterImage: same ? base.characterImage : null,
    petPhotoUrl: same ? base.petPhotoUrl : null,
    previewUrl: c.previewUrl,
    hasEmail: false,
    createdAt: c.createdAt,
  };
}

/** Keeps the owner's creations + allowance fresh while anything is still being painted. */
function useCreations(enabled: boolean, initial: { creations: Creation[]; usage: Usage } | null) {
  const [data, setData] = useState(initial);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const res = await fetch("/api/creations", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setData((await res.json()) as { creations: Creation[]; usage: Usage });
  }, [enabled]);
  const anyBusy = !!data?.creations.some((c) => IN_PROGRESS.includes(c.status));
  useEffect(() => {
    if (!enabled || !anyBusy) return;
    const t = setInterval(() => void refresh(), 5000);
    return () => clearInterval(t);
  }, [enabled, anyBusy, refresh]);
  return { data, refresh };
}

export function ArtworkExperience({
  initial,
  token,
  product,
  isOwner,
  petId,
  history,
}: {
  initial: View;
  token: string | null;
  product: Product;
  isOwner: boolean;
  petId: string | null;
  history: { creations: Creation[]; usage: Usage } | null;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [view, setView] = useState<View>(initial);
  const [pollError, setPollError] = useState(false);
  const trackedViews = useRef(new Set<string>());
  const { data: creations, refresh: refreshCreations } = useCreations(isOwner, history);

  useEffect(() => {
    if (!IN_PROGRESS.includes(view.status)) return;
    let stop = false;
    let failures = 0;
    const tick = async () => {
      try {
        const res = await fetch(`/api/artworks/${view.id}${token && !isOwner ? `?t=${encodeURIComponent(token)}` : ""}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as View;
        failures = 0;
        setPollError(false);
        if (stop) return;
        setView(next);
        if (!IN_PROGRESS.includes(next.status)) {
          void refreshCreations();
          return;
        }
      } catch {
        failures++;
        if (failures >= 3) setPollError(true);
      }
      if (!stop) setTimeout(tick, Math.min(2500 + failures * 1500, 10000));
    };
    const t = setTimeout(tick, 2000);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [view.id, view.status, token, isOwner, refreshCreations]);

  useEffect(() => {
    if (view.status !== "ready" || trackedViews.current.has(view.id)) return;
    trackedViews.current.add(view.id);
    trackClient("artwork_viewed", { character: view.character.slug });
    trackClient("wall_mockup_viewed", { character: view.character.slug, artwork_id: view.id });
  }, [view.status, view.id, view.character.slug]);

  function select(c: Creation) {
    if (c.id === view.id) return;
    trackClient("artwork_selected", { character: c.character.slug, artwork_id: c.id, generation_number: c.generationNumber });
    setView((v) => viewFromCreation(c, v));
    // Keep the URL shareable/refreshable without a server round trip.
    window.history.replaceState(null, "", `/${locale}/artwork/${c.id}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
    // Pick up per-artwork details (e.g. whether an email link was requested).
    void fetch(`/api/artworks/${c.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<View>) : null))
      .then((full) => full && setView((v) => (v.id === full.id ? full : v)));
  }

  const usage = creations?.usage ?? null;
  const limitReached = !!usage && usage.remaining <= 0;
  const createHref = petId ? `/create?pet=${petId}` : "/create";
  const gallery = isOwner && creations && creations.creations.length > 0 && (
    <CreationsGallery className="mt-14" creations={creations.creations} usage={creations.usage} activeId={view.id} onSelect={select} />
  );

  if (IN_PROGRESS.includes(view.status)) {
    return (
      <div>
        <Progress view={view} />
        {pollError && <Alert className="mx-auto mt-6 max-w-md">{t("artwork.pollError")}</Alert>}
        {isOwner && (
          <div className="mx-auto mt-10 max-w-md">
            <EmailCapture key={view.id} artworkId={view.id} done={view.hasEmail} label={t("artwork.emailWhileWaiting")} />
          </div>
        )}
        {gallery}
      </div>
    );
  }

  if (view.status === "needs_review") {
    return (
      <div>
        <div className="mx-auto max-w-md text-center">
          <h1 className="text-3xl">{t("artwork.reviewTitle")}</h1>
          <p className="mt-4 text-ink-soft">{t("artwork.reviewBody")}</p>
          {isOwner && (
            <div className="mt-8 text-left">
              <EmailCapture key={view.id} artworkId={view.id} done={view.hasEmail} label={t("artwork.emailWhereToSend")} />
            </div>
          )}
        </div>
        {gallery}
      </div>
    );
  }

  if (view.status === "failed") {
    return (
      <div>
        <div className="mx-auto max-w-md text-center">
          <h1 className="text-3xl">{t("artwork.failedTitle")}</h1>
          <p className="mt-4 text-ink-soft">{t("artwork.failedBody")}</p>
          {isOwner && !limitReached && (
            <div className="mt-8 flex flex-col gap-3">
              {petId && (
                <Link href={`/create?pet=${petId}&character=${view.character.slug}`} className={buttonClasses("primary", "lg")}>
                  {t("artwork.tryAgain")}
                </Link>
              )}
              <Link href="/create" className={buttonClasses("secondary", "lg")}>
                {t("artwork.differentPhoto")}
              </Link>
            </div>
          )}
        </div>
        {gallery}
      </div>
    );
  }

  const orderHref = `/order/${view.id}${token && !isOwner ? `?t=${encodeURIComponent(token)}` : ""}`;
  const price = formatPrice(product.priceCents, product.currency, intlLocale(locale));
  const pet = view.petName ?? t("artwork.yourPet");
  const name = characterName(t, view.character.slug, view.character.name);
  const alt = t("artwork.alt", { pet, character: name });
  const title = t("artwork.title", { pet, characterAs: characterAs(t, view.character.slug, name) });

  return (
    <div>
      <div className="grid gap-8 md:grid-cols-[1.45fr_1fr] md:items-start md:gap-10">
        <div className="md:order-2 md:pt-2">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-accent">{t("artwork.eyebrow")}</p>
          <h1 className="mt-2 text-[2rem] leading-tight sm:text-4xl">{title}</h1>
          <p className="mt-2 hidden font-serif text-lg italic text-ink-soft md:block">{t("artwork.motto")}</p>
        </div>

        <div className="-mx-4 sm:mx-0 md:order-1 md:row-span-2">
          <ArtworkShowcase imageUrl={view.previewUrl} alt={alt} className="px-4 sm:px-0" />
        </div>

        <div className="md:order-3">
          <p className="text-center font-serif text-lg italic text-ink-soft md:hidden">{t("artwork.motto")}</p>

          {limitReached && usage && (
            <div className="mt-5 rounded-2xl border border-gold/40 bg-gold/10 p-4 md:mt-0">
              <p className="font-serif text-lg text-ink">{t("artwork.limitTitle", { limit: usage.limit })}</p>
              <p className="mt-1 text-sm text-ink-soft">{t("artwork.limitBody")}</p>
            </div>
          )}

          <div className="mt-5 flex flex-col gap-3">
            <Link href={orderHref} className={buttonClasses("primary", "lg", "w-full")} onClick={() => trackClient("order_clicked", { character: view.character.slug, artwork_id: view.id })}>
              {limitReached ? t("artwork.orderArtwork", { price }) : t("artwork.orderPrint", { price })}
            </Link>
            {isOwner && !limitReached && (
              <Link href={createHref} className={buttonClasses("secondary", "lg", "w-full")}>
                {t("artwork.tryAnother")}
              </Link>
            )}
            {isOwner && creations && creations.creations.length > 1 && (
              <a href="#creations" className={buttonClasses("ghost", "md", "w-full")}>
                {t("artwork.viewCreations")}
              </a>
            )}
          </div>

          <div className="mt-6 rounded-2xl border border-line bg-surface/70 p-5">
            <h2 className="font-sans text-base font-semibold">{productName(t, product.slug, product.name)}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{productDescription(t, product.slug, product.description)}</p>
            <dl className="mt-4 grid grid-cols-2 gap-2">
              {product.variants.map((v) => (
                <div key={v.sku} className="rounded-xl border border-line px-3 py-2">
                  <dt className="text-xs text-muted">{variantName(t, v.sku, v.name)}</dt>
                  <dd className="font-serif text-xl">{formatPrice(v.priceCents, product.currency, intlLocale(locale))}</dd>
                </div>
              ))}
            </dl>
            <ul className="mt-3 space-y-1 text-sm text-ink-soft">
              <li>{t("artwork.checkedByPerson")}</li>
              <li>{t("artwork.localDelivery", { city: site.city })}</li>
            </ul>
          </div>

          {isOwner && !view.hasEmail && (
            <div className="mt-6">
              <EmailCapture key={view.id} artworkId={view.id} done={false} label={t("artwork.emailSendThis")} />
            </div>
          )}
        </div>
      </div>

      {gallery}

      {/* Mobile: keep the order action in reach while browsing creations. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur md:hidden">
        <Link href={orderHref} className={buttonClasses("primary", "lg", "w-full")} onClick={() => trackClient("order_clicked", { character: view.character.slug, artwork_id: view.id, placement: "sticky" })}>
          {limitReached ? t("artwork.orderArtwork", { price }) : t("artwork.orderPrint", { price })}
        </Link>
      </div>
      <div className="h-20 md:hidden" aria-hidden />
    </div>
  );
}
