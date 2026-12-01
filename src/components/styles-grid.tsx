"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { CharacterArt } from "@/components/character-art";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type StyleCard = { slug: string; name: string; tagline: string; presentation: "feminine" | "masculine" | "neutral"; cardImage: string | null; accentColor: string };

const FILTERS = ["all", "feminine", "masculine"] as const;
type Filter = (typeof FILTERS)[number];

/** Character cards on the landing page, filterable by look. Each card starts the create flow with that character. */
export function StylesGrid({ characters }: { characters: StyleCard[] }) {
  const t = useTranslations("home.styles");
  const [filter, setFilter] = useState<Filter>("all");
  const shown = characters.filter((c) => filter === "all" || c.presentation === filter || c.presentation === "neutral");

  return (
    <>
      <div role="group" aria-label={t("filterLabel")} className="mt-8 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={cn(
              "h-10 rounded-full px-5 text-sm font-semibold transition",
              filter === f ? "bg-ink text-paper" : "bg-surface text-ink shadow-[0_0_0_1px_var(--color-line)] hover:shadow-[0_0_0_1px_var(--color-ink-soft)]",
            )}
          >
            {t(`filters.${f}`)}
          </button>
        ))}
      </div>
      <ul className="mt-8 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {shown.map((c) => (
          <li key={c.slug} className="min-w-0">
            <Link
              href={`/create?character=${c.slug}`}
              className="group flex h-full flex-col overflow-hidden rounded-[1.5rem] bg-surface p-2 shadow-[var(--shadow-card)] ring-1 ring-line/70 transition duration-300 hover:-translate-y-1 hover:ring-accent/40 sm:p-2.5"
            >
              <div className="relative aspect-[4/5] overflow-hidden rounded-[1.1rem] bg-paper-deep">
                <CharacterArt slug={c.slug} accent={c.accentColor} image={c.cardImage} name={c.name} />
              </div>
              <div className="flex flex-1 flex-col px-2 pb-2 pt-3 sm:px-3">
                <h3 className="hyphens-auto text-lg leading-tight [overflow-wrap:anywhere] sm:text-xl">{c.name}</h3>
                <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-soft sm:text-sm">{c.tagline}</p>
                <div className="mt-auto flex pt-3">
                  <span className="rounded-full bg-blush px-3 py-1.5 text-xs font-bold text-highlight transition group-hover:bg-accent group-hover:text-on-accent">{t("choose")}</span>
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
