import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { characterName, characterTagline } from "@/i18n/catalog";
import { CreateWizard } from "@/components/create/create-wizard";
import { SiteHeader } from "@/components/site-chrome";
import { getGenerationUsage, listCreations } from "@/server/artworks/service";
import { getStorefront } from "@/server/catalog/queries";
import { getEnv } from "@/lib/env";
import { getOwnedPet } from "@/server/pets/service";
import { getSessionProfileId } from "@/server/session/customer";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("create"), robots: { index: true } };
}

export default async function CreatePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ pet?: string; character?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const { pet: petId, character } = await searchParams;
  const characters = (await getStorefront()).characters.map((c) => ({ ...c, name: characterName(t, c.slug, c.name), tagline: characterTagline(t, c.slug, c.tagline) }));

  // Restore progress after a refresh (?pet=…): only the owner's validated pet.
  let initialPet: { id: string; name: string | null; previewUrl: string } | null = null;
  const profileId = await getSessionProfileId();
  if (petId && profileId && /^[0-9a-f-]{36}$/i.test(petId)) {
    const pet = await getOwnedPet(profileId, petId);
    if (pet?.validationStatus === "passed" && pet.imageKey) {
      initialPet = { id: pet.id, name: pet.name, previewUrl: await getStorage().signedUrl(pet.imageKey, 3600) };
    }
  }

  const limit = getEnv().MAX_GENERATIONS_PER_SESSION;
  const history = profileId
    ? { creations: await listCreations(profileId), usage: await getGenerationUsage(profileId) }
    : { creations: [], usage: { used: 0, inProgress: 0, limit, remaining: limit } };

  return (
    <>
      <SiteHeader minimal />
      <main className="mx-auto max-w-4xl px-4 pb-24 pt-6 sm:px-6 sm:pt-10">
        <CreateWizard
          characters={characters}
          initialPet={initialPet}
          initialCharacter={characters.some((c) => c.slug === character) ? character! : null}
          turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? null}
          history={history}
        />
      </main>
    </>
  );
}
