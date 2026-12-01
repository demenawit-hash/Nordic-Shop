"use client";

import { useTranslations } from "next-intl";
import { characterName } from "@/i18n/catalog";
import { cn } from "@/lib/utils";
import type { PublicArtworkStage } from "@/lib/messages";

export type Creation = {
  id: string;
  status: PublicArtworkStage;
  character: { slug: string; name: string };
  generationNumber: number | null;
  previewUrl: string | null;
  thumbUrl: string | null;
  createdAt: string;
};
export type Usage = { used: number; inProgress: number; limit: number; remaining: number };

const IN_PROGRESS: PublicArtworkStage[] = ["queued", "generating", "evaluating", "finalizing"];

/** The guest's creations, plus empty slots for the free portraits they still have. */
export function CreationsGallery({
  creations,
  usage,
  activeId,
  onSelect,
  className,
  title,
}: {
  creations: Creation[];
  usage: Usage;
  activeId?: string | null;
  onSelect: (c: Creation) => void;
  className?: string;
  title?: string;
}) {
  const t = useTranslations();
  const empty = Math.max(0, usage.limit - creations.length);
  return (
    <section id="creations" className={cn("scroll-mt-20", className)} aria-labelledby="creations-title">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="creations-title" className="text-3xl">
          {title ?? t("gallery.title")}
        </h2>
        <p className="text-sm text-muted" data-testid="usage">
          {t("gallery.usage", { used: usage.used, limit: usage.limit })}
        </p>
      </div>
      <ul className="mt-4 grid grid-cols-4 gap-2.5 sm:gap-4">
        {creations.map((c, i) => {
          const active = c.id === activeId;
          const busy = IN_PROGRESS.includes(c.status);
          const name = characterName(t, c.character.slug, c.character.name);
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onSelect(c)}
                aria-current={active || undefined}
                aria-label={t(active ? "gallery.itemActive" : "gallery.item", { name })}
                className={cn(
                  "group block w-full overflow-hidden rounded-2xl bg-paper-deep text-left shadow-[var(--shadow-card)] ring-2 ring-offset-2 ring-offset-paper transition",
                  active ? "ring-accent" : "ring-transparent hover:ring-line",
                )}
              >
                <div className="relative aspect-[2/3]">
                  {c.thumbUrl ? (
                    <img src={c.thumbUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <div
                      className={cn(
                        "grid h-full place-items-center bg-gradient-to-b from-[#3a2a1c] to-[#120c08] p-1 text-center text-[10px] leading-tight text-[#f2e8d8]/80 sm:text-xs",
                        busy && "animate-pulse",
                      )}
                    >
                      {busy ? t("gallery.painting") : c.status === "needs_review" ? t("gallery.finalTouches") : ""}
                    </div>
                  )}
                  <span className="absolute left-1 top-1 grid size-5 place-items-center rounded-full bg-paper/90 text-[10px] font-semibold text-ink">
                    {c.generationNumber ?? i + 1}
                  </span>
                </div>
              </button>
              <p className="mt-1 truncate text-[11px] text-ink-soft sm:text-xs">{name}</p>
            </li>
          );
        })}
        {Array.from({ length: empty }, (_, i) => (
          <li key={`empty-${i}`} aria-hidden>
            <div className="aspect-[2/3] rounded-2xl border-2 border-dashed border-line bg-surface/50" />
          </li>
        ))}
      </ul>
    </section>
  );
}
