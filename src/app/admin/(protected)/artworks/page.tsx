import { desc, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { ArtworkBadge } from "@/components/admin/status";
import { cn, formatDateTime } from "@/lib/utils";
import { getDb } from "@/server/db/client";
import { artworks, generationOutputs } from "@/server/db/schema";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "needs_review", label: "Needs review" },
  { key: "failed", label: "Failed" },
  { key: "in_progress", label: "In progress" },
  { key: "all", label: "All" },
];

export default async function AdminArtworks({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "needs_review" } = await searchParams;
  const db = await getDb();
  const where =
    status === "all"
      ? undefined
      : status === "in_progress"
        ? inArray(artworks.status, ["queued", "generating", "evaluating", "finalizing"])
        : eq(artworks.status, status as "needs_review" | "failed");
  const list = await db.query.artworks.findMany({ where, orderBy: desc(artworks.createdAt), limit: 120, with: { character: true, pet: true } });
  const storage = getStorage();
  const thumbs = new Map<string, string>();
  const outs = list.length ? await db.query.generationOutputs.findMany({ where: inArray(generationOutputs.artworkId, list.map((a) => a.id)) }) : [];
  for (const a of list) {
    const out = outs.find((o) => o.id === a.selectedOutputId) ?? outs.filter((o) => o.artworkId === a.id).at(-1);
    const key = out?.thumbKey ?? out?.rawKey ?? a.pet.imageKey;
    if (key) thumbs.set(a.id, await storage.signedUrl(key, 900));
  }

  return (
    <div>
      <h1 className="text-3xl">Artworks</h1>
      <div className="mt-6 flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <Link key={t.key} href={`/admin/artworks?status=${t.key}`} className={cn("rounded-full px-4 py-1.5 text-sm", status === t.key ? "bg-ink text-paper" : "bg-surface ring-1 ring-line")}>
            {t.label}
          </Link>
        ))}
      </div>
      {list.length === 0 && <p className="mt-6 text-sm text-muted">Nothing here.</p>}
      <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {list.map((a) => (
          <li key={a.id}>
            <Link href={`/admin/artworks/${a.id}`} className="block overflow-hidden rounded-xl border border-line bg-surface hover:shadow">
              <div className="aspect-[2/3] bg-paper">{thumbs.get(a.id) && <img src={thumbs.get(a.id)} alt="" className="h-full w-full object-cover" />}</div>
              <div className="space-y-1 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{a.character.name}</span>
                  <ArtworkBadge status={a.status} />
                </div>
                <p className="text-xs text-muted">{formatDateTime(a.createdAt)}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
