import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { IdentifyProfile } from "@/components/analytics-provider";
import { ArtworkExperience } from "@/components/artwork/artwork-experience";
import { SiteHeader } from "@/components/site-chrome";
import { getArtworkView, getGenerationUsage, listCreations } from "@/server/artworks/service";
import { getStorefront } from "@/server/catalog/queries";
import { getDb } from "@/server/db/client";
import { artworks } from "@/server/db/schema";
import { getSessionProfileId } from "@/server/session/customer";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("artwork"), robots: { index: false } };
}

export default async function ArtworkPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { t } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const profileId = await getSessionProfileId();
  const view = await getArtworkView(id, { profileId, token: t ?? null });
  if (!view) notFound();
  const { product } = await getStorefront();
  const isOwner = !!view.shareToken;
  let petId: string | null = null;
  let history = null;
  if (isOwner && profileId) {
    const db = await getDb();
    petId = (await db.query.artworks.findFirst({ where: eq(artworks.id, id), columns: { petId: true } }))?.petId ?? null;
    const [creations, usage] = await Promise.all([listCreations(profileId), getGenerationUsage(profileId)]);
    history = { creations, usage };
  }

  return (
    <>
      <IdentifyProfile id={profileId} />
      <SiteHeader minimal />
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-5 sm:px-6 sm:pt-10">
        <ArtworkExperience initial={view} token={t ?? view.shareToken} product={product} isOwner={isOwner} petId={petId} history={history} />
      </main>
    </>
  );
}
