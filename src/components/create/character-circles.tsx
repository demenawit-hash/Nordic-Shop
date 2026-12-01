"use client";

import { useTranslations } from "next-intl";
import { characterName } from "@/i18n/catalog";

type Character = { slug: string; name: string; cardImage: string | null };

/** The six strongest sample portraits, alternating dog / cat (a checkerboard in the 3×2 mobile grid). */
const TEASER = ["trendsetter", "ermine-king", "professor", "diva", "royal-queen", "lady-in-green"];

/** Small round character portraits that gently bob, as a teaser above the upload form. */
export function CharacterCircles({ characters }: { characters: Character[] }) {
  const t = useTranslations();
  const withImages = TEASER.map((slug) => characters.find((c) => c.slug === slug && c.cardImage)).filter((c): c is Character => !!c);
  if (withImages.length === 0) return null;
  return (
    <div className="mt-6">
      <ul className="mx-auto grid w-fit grid-cols-3 gap-x-6 gap-y-4 sm:mx-0 sm:flex sm:gap-3">
        {withImages.map((c, i) => (
          <li key={c.slug} className="animate-[float_3.2s_ease-in-out_infinite]" style={{ animationDelay: `${i * 0.25}s` }}>
            <img
              src={c.cardImage!}
              alt={characterName(t, c.slug, c.name)}
              title={characterName(t, c.slug, c.name)}
              className="size-16 rounded-full object-cover object-top shadow-[0_8px_18px_-8px_rgba(0,0,0,0.6)] ring-4 ring-surface sm:size-14"
              loading="lazy"
            />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-center text-sm text-muted sm:text-left">{t("create.charactersTeaser", { count: characters.length })}</p>
    </div>
  );
}
