"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { CreationsGallery, type Creation, type Usage } from "@/components/artwork/creations-gallery";
import { CharacterArt } from "@/components/character-art";
import { Button, buttonClasses } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { apiErrorMessage, photoRejectionMessage } from "@/i18n/catalog";
import { Link, useRouter } from "@/i18n/navigation";
import { getUtm, identifyClient, trackClient } from "@/lib/client/analytics";
import { cn } from "@/lib/utils";
import { CharacterCircles } from "./character-circles";
import { prepareImage } from "./image-prep";
import { PhotoScan } from "./photo-scan";
import { Turnstile } from "./turnstile";

type Character = { slug: string; name: string; tagline: string; presentation: string; cardImage: string | null; accentColor: string };
type Pet = { id: string; name: string | null; previewUrl: string | null };

type Phase = "idle" | "uploading" | "validating" | "rejected";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

/** A failed request; `code` is the API's stable error code (or a client-side one such as NETWORK). */
class ApiError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {
    throw new ApiError("NETWORK");
  });
  const json = (await res.json().catch(() => ({}))) as { code?: string };
  if (!res.ok) throw new ApiError(json.code ?? "GENERIC");
  return json as T;
}

function LimitReached({ usage, latestId }: { usage: Usage; latestId: string | null }) {
  const t = useTranslations("create");
  return (
    <div className="rounded-[1.75rem] bg-blush/70 p-6 ring-1 ring-line" role="status">
      <p className="font-serif text-2xl font-semibold text-ink">{t("limitTitle", { limit: usage.limit })}</p>
      <p className="mt-1 text-ink-soft">{t("limitBody")}</p>
      {latestId && (
        <Link href={`/artwork/${latestId}#creations`} className={buttonClasses("primary", "md", "mt-4")}>
          {t("viewCreations")}
        </Link>
      )}
    </div>
  );
}

function Steps({ current }: { current: 1 | 2 | 3 }) {
  const t = useTranslations("create");
  const labels = [t("steps.upload"), t("steps.character"), t("steps.portrait")];
  return (
    <ol className="mb-10 flex items-center gap-2 rounded-full bg-surface p-2 text-xs shadow-[var(--shadow-card)] ring-1 ring-line/70 sm:text-sm" aria-label={t("progressLabel")}>
      {labels.map((l, i) => {
        const n = (i + 1) as 1 | 2 | 3;
        return (
          <li key={l} className="flex min-w-0 flex-1 items-center gap-2" aria-current={n === current ? "step" : undefined}>
            <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold", n <= current ? "bg-accent text-on-accent" : "bg-blush text-muted")}>{n}</span>
            <span className={cn("truncate", n === current ? "font-semibold text-ink" : "text-muted")}>{l}</span>
            {i < labels.length - 1 && <span className="h-px flex-1 bg-line" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

export function CreateWizard({
  characters,
  initialPet,
  initialCharacter,
  turnstileSiteKey,
  history,
}: {
  characters: Character[];
  initialPet: Pet | null;
  initialCharacter: string | null;
  turnstileSiteKey: string | null;
  history: { creations: Creation[]; usage: Usage };
}) {
  const t = useTranslations();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pet, setPet] = useState<Pet | null>(initialPet);
  const [petName, setPetName] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(initialCharacter);
  const [creating, setCreating] = useState(false);
  const [captcha, setCaptcha] = useState<string | undefined>();
  const onToken = useCallback((t: string | undefined) => setCaptcha(t), []);
  const [usage, setUsage] = useState<Usage>(history.usage);
  // One id per "create" intent: a retried request (double tap, flaky network) returns the same artwork instead of a new one.
  const requestId = useRef<string | null>(null);
  const limitReached = usage.remaining <= 0;
  const latestId = history.creations.at(-1)?.id ?? null;
  const viewedTracked = useRef(false);

  useEffect(() => {
    if (!pet || viewedTracked.current) return;
    viewedTracked.current = true;
    trackClient("character_viewed", { count: characters.length });
  }, [pet, characters.length]);

  function choose(slug: string) {
    setSelected(slug);
    requestId.current = null;
    trackClient("character_selected", { character: slug });
  }

  async function handleFile(file: File) {
    setError(null);
    setPhase("uploading");
    trackClient("upload_started");
    try {
      const { blob, type, previewUrl } = await prepareImage(file);
      setLocalPreview(previewUrl);
      const { petId, upload, profileId } = await postJson<{ petId: string; profileId: string; upload: { url: string; method: "PUT"; headers: Record<string, string> } }>("/api/uploads", {
        contentType: type,
        size: blob.size,
        name: petName.trim() || undefined,
        utm: getUtm(),
      });
      identifyClient(profileId);
      const put = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: blob });
      if (!put.ok) throw new ApiError("UPLOAD_FAILED");
      trackClient("upload_completed");
      setPhase("validating");
      const result = await postJson<{ passed: boolean; reason?: string; code?: string; params?: Record<string, string | number>; species?: string }>(`/api/uploads/${petId}/complete`, { turnstileToken: captcha });
      if (!result.passed) {
        setPhase("rejected");
        setError(photoRejectionMessage(t, result));
        trackClient("quality_check_failed");
        return;
      }
      trackClient("quality_check_passed", { pet_type: result.species });
      setPet({ id: petId, name: petName.trim() || null, previewUrl });
      setPhase("idle");
      // Keep progress if the page is refreshed.
      const q = new URLSearchParams({ pet: petId });
      if (selected) q.set("character", selected);
      router.replace(`/create?${q.toString()}`, { scroll: false });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setPhase("rejected");
      // Image preparation (decode/resize) failures have no code: treat the photo as unreadable.
      setError(apiErrorMessage(t, e instanceof ApiError ? e.code : "UNREADABLE_IMAGE"));
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function createPortrait() {
    if (!pet || !selected) return;
    setCreating(true);
    setError(null);
    requestId.current ??= crypto.randomUUID();
    try {
      const { artworkId } = await postJson<{ artworkId: string }>("/api/artworks", {
        petId: pet.id,
        characterSlug: selected,
        turnstileToken: captcha,
        requestId: requestId.current,
      });
      trackClient("generation_started", { character: selected, generation_number: usage.used + usage.inProgress + 1 });
      router.push(`/artwork/${artworkId}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "GENERATION_LIMIT") setUsage((u) => ({ ...u, remaining: 0 }));
      else setError(apiErrorMessage(t, e instanceof ApiError ? e.code : undefined));
      requestId.current = null;
      setCreating(false);
    }
  }

  const busy = phase === "uploading" || phase === "validating";

  if (!pet) {
    return (
      <div>
        <Steps current={1} />
        {limitReached && <LimitReached usage={usage} latestId={latestId} />}
        <h1 className={cn("text-4xl leading-[1.05] sm:text-5xl", limitReached && "mt-8")}>{t("create.uploadTitle")}</h1>
        <p className="mt-3 text-lg text-ink-soft">{t("create.uploadBody")}</p>

        <CharacterCircles characters={characters} />

        <div className="mt-8">
          <Label htmlFor="pet-name">{t("create.petName")}</Label>
          <Input id="pet-name" value={petName} onChange={(e) => setPetName(e.target.value)} maxLength={40} placeholder={t("create.petNamePlaceholder")} autoComplete="off" />
        </div>

        <input
          ref={fileRef}
          id="pet-photo"
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
          }}
          disabled={busy}
          data-testid="photo-input"
        />
        {busy ? (
          <PhotoScan previewUrl={localPreview} phase={phase} alt={t("create.yourPhoto")} />
        ) : (
          <label
            htmlFor="pet-photo"
            className="group mt-5 flex min-h-64 cursor-pointer flex-col items-center justify-center gap-3 rounded-[2rem] border-2 border-dashed border-accent/35 bg-surface p-6 text-center shadow-[var(--shadow-card)] transition hover:border-accent hover:bg-blush/30"
          >
            <span className="grid size-16 place-items-center rounded-full bg-accent text-3xl text-on-accent shadow-[0_4px_0_0_var(--color-accent-deep)] transition group-hover:-translate-y-0.5" aria-hidden>
              +
            </span>
            <span className="font-serif text-2xl font-semibold">{t("create.choosePhoto")}</span>
            <span className="text-sm text-muted">{t("create.formats")}</span>
          </label>
        )}

        {error && (
          <Alert tone="danger" className="mt-4">
            {error}
          </Alert>
        )}

        <Turnstile siteKey={turnstileSiteKey} onToken={onToken} />

        <div className="mt-6 flex flex-wrap justify-center gap-2 text-sm text-ink">
          <div className="chip font-normal">{t("create.tips.face")}</div>
          <div className="chip font-normal">{t("create.tips.light")}</div>
          <div className="chip font-normal">{t("create.tips.single")}</div>
        </div>
        <p className="mt-6 text-center text-xs text-muted">
          {t.rich("create.consent", {
            terms: (chunks) => (
              <Link href="/terms" className="underline">
                {chunks}
              </Link>
            ),
            privacy: (chunks) => (
              <Link href="/privacy" className="underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>
    );
  }

  return (
    <div>
      <Steps current={2} />
      <div className="flex items-center gap-4">
        {pet.previewUrl && <img src={pet.previewUrl} alt={pet.name ?? t("create.yourPet")} className="size-20 rounded-2xl object-cover shadow-[var(--shadow-card)] ring-4 ring-surface" />}
        <div>
          <h1 className="text-3xl leading-tight sm:text-5xl">{pet.name ? t("create.chooseTitleFor", { name: pet.name }) : t("create.chooseTitle")}</h1>
          <button
            type="button"
            className="mt-1 text-sm text-muted underline"
            onClick={() => {
              setPet(null);
              setPhase("idle");
              router.replace("/create", { scroll: false });
            }}
          >
            {t("create.differentPhoto")}
          </button>
        </div>
      </div>

      <fieldset className="mt-8">
        <legend className="sr-only">{t("create.characterLegend")}</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {characters.map((c) => {
            const active = selected === c.slug;
            return (
              <label key={c.slug} className={cn("group block min-w-0 cursor-pointer rounded-[1.5rem] bg-surface shadow-[var(--shadow-card)] ring-2 transition-shadow", active ? "ring-accent" : "ring-line/70 hover:ring-accent/40")}>
                <input type="radio" name="character" value={c.slug} checked={active} onChange={() => choose(c.slug)} className="peer sr-only" />
                {/* The focus ring is on the card's content, the radio's sibling. */}
                <div className="h-full rounded-[1.5rem] p-2 outline-2 outline-offset-2 outline-transparent peer-focus-visible:outline-accent">
                  <div className="overflow-hidden rounded-[1.1rem]">
                    <div className="aspect-[4/5]">
                      <CharacterArt slug={c.slug} accent={c.accentColor} image={c.cardImage} name={c.name} />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 px-1.5">
                    <span className="min-w-0 hyphens-auto font-serif text-lg font-semibold leading-tight [overflow-wrap:anywhere]">{c.name}</span>
                    <span className={cn("grid size-6 shrink-0 place-items-center rounded-full border-2", active ? "border-accent bg-accent text-[11px] text-on-accent" : "border-line")} aria-hidden>
                      {active ? "✓" : ""}
                    </span>
                  </div>
                  <p className="mt-0.5 px-1.5 pb-1.5 text-[13px] leading-snug text-ink-soft">{c.tagline}</p>
                </div>
              </label>
            );
          })}
        </div>
      </fieldset>

      {error && (
        <Alert tone="danger" className="mt-6">
          {error}
        </Alert>
      )}
      <Turnstile siteKey={turnstileSiteKey} onToken={onToken} />

      {limitReached ? (
        <div className="mt-8">
          <LimitReached usage={usage} latestId={latestId} />
        </div>
      ) : (
        <div className="sticky bottom-0 -mx-4 mt-8 border-t border-line bg-paper/95 px-4 py-4 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0">
          <Button size="lg" className="w-full" disabled={!selected} loading={creating} onClick={createPortrait}>
            {selected ? t("create.createButton", { name: characters.find((c) => c.slug === selected)?.name ?? "" }) : t("create.chooseFirst")}
          </Button>
          <p className="mt-2 text-center text-xs text-muted">
            {t("create.footnote", { remaining: usage.remaining, limit: usage.limit })}
          </p>
        </div>
      )}

      {history.creations.length > 0 && (
        <CreationsGallery
          className="mt-12"
          creations={history.creations}
          usage={usage}
          onSelect={(c) => {
            trackClient("artwork_selected", { character: c.character.slug, artwork_id: c.id, generation_number: c.generationNumber });
            router.push(`/artwork/${c.id}`);
          }}
        />
      )}
    </div>
  );
}
