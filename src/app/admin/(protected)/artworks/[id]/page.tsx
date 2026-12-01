import { asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPostButton } from "@/components/admin/actions";
import { ArtworkBadge } from "@/components/admin/status";
import { Badge, Card } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";
import { getDb } from "@/server/db/client";
import { artworks, generationOutputs, generations } from "@/server/db/schema";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";

/** Full trace: artwork → generations (provider job, model, recipe, cost, timing) → outputs → evaluation. */
export default async function AdminArtwork({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const art = await db.query.artworks.findFirst({ where: eq(artworks.id, id), with: { pet: true, character: true, recipe: true } });
  if (!art) notFound();
  const gens = await db.query.generations.findMany({ where: eq(generations.artworkId, id), orderBy: asc(generations.attempt) });
  const outs = await db.query.generationOutputs.findMany({ where: eq(generationOutputs.artworkId, id) });
  const storage = getStorage();
  const source = art.pet.imageKey ? await storage.signedUrl(art.pet.imageKey, 900) : null;
  const urls = new Map<string, string>();
  for (const o of outs) urls.set(o.id, await storage.signedUrl(o.upscaledKey ?? o.rawKey, 900));
  const totalCost = gens.reduce((s, g) => s + g.costCents, 0);
  const inProgress = ["queued", "generating", "evaluating", "finalizing"].includes(art.status);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/artworks" className="text-sm text-muted hover:text-ink">
          ← Artworks
        </Link>
        <h1 className="text-3xl">{art.character.name}</h1>
        <ArtworkBadge status={art.status} />
        {art.failureReason && <Badge tone="danger">{art.failureReason}</Badge>}
      </div>
      <Card className="flex flex-wrap items-start gap-6">
        {source && <img src={source} alt="Original" className="w-40 rounded-md ring-1 ring-line" />}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Artwork</dt>
          <dd className="font-mono text-xs">{art.id}</dd>
          <dt className="text-muted">Pet</dt>
          <dd>
            {art.pet.name ?? "—"} · {art.pet.species}
          </dd>
          <dt className="text-muted">Recipe</dt>
          <dd>
            v{art.recipe.version} · {art.recipe.model}
          </dd>
          <dt className="text-muted">Job run</dt>
          <dd className="font-mono text-xs">{art.jobRunId ?? "inline"}</dd>
          <dt className="text-muted">Total AI cost</dt>
          <dd>{totalCost.toFixed(2)} ¢</dd>
          <dt className="text-muted">Created</dt>
          <dd>{formatDateTime(art.createdAt)}</dd>
          <dt className="text-muted">Customer email</dt>
          <dd>{art.notifyEmail ?? "—"}</dd>
        </dl>
        <div className="ml-auto">
          <AdminPostButton url={`/api/admin/artworks/${id}/action`} body={{ action: "regenerate" }} variant="secondary" disabled={inProgress} confirm="Generate a new attempt (costs one generation)?">
            Regenerate
          </AdminPostButton>
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        {gens.map((g) => {
          const o = outs.find((x) => x.generationId === g.id);
          const selected = o && o.id === art.selectedOutputId;
          return (
            <Card key={g.id} className={selected ? "ring-2 ring-success" : ""}>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold">Attempt {g.attempt}</span>
                <Badge>{g.trigger}</Badge>
                <Badge tone={g.status === "succeeded" ? "success" : g.status === "failed" ? "danger" : "info"}>{g.status}</Badge>
                {o?.passed === true && <Badge tone="success">passed QC</Badge>}
                {o?.passed === false && <Badge tone="warning">failed QC</Badge>}
                {selected && <Badge tone="success">selected</Badge>}
              </div>
              {o && urls.get(o.id) && <img src={urls.get(o.id)} alt={`Attempt ${g.attempt}`} className="mt-4 w-full rounded-md ring-1 ring-line" />}
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                <dt className="text-muted">Provider job</dt>
                <dd className="break-all font-mono">{g.providerJobId ?? "—"}</dd>
                <dt className="text-muted">Model</dt>
                <dd>
                  {g.provider} · {g.model} · recipe v{g.recipeVersion} · seed {g.seed}
                </dd>
                <dt className="text-muted">Duration</dt>
                <dd>{g.durationMs ? `${(g.durationMs / 1000).toFixed(1)}s` : "—"}</dd>
                <dt className="text-muted">Cost</dt>
                <dd>{g.costCents.toFixed(2)} ¢</dd>
                {g.error && (
                  <>
                    <dt className="text-muted">Error</dt>
                    <dd className="text-danger">{g.error}</dd>
                  </>
                )}
                {o?.evaluation && (
                  <>
                    <dt className="text-muted">Evaluation</dt>
                    <dd>
                      identity {o.evaluation.identity_score} · character {o.evaluation.character_score} · technical {o.evaluation.technical_score}
                      <span className="block text-muted">by {o.evaluation.evaluator}</span>
                      {o.evaluation.issues.length > 0 && <span className="block text-danger">{o.evaluation.issues.join(", ")}</span>}
                    </dd>
                  </>
                )}
                {o?.printDpi && (
                  <>
                    <dt className="text-muted">Print</dt>
                    <dd>
                      {o.printWidth}×{o.printHeight}px · {o.printDpi} DPI effective
                    </dd>
                  </>
                )}
              </dl>
              {o && !selected && !inProgress && (
                <div className="mt-4">
                  <AdminPostButton url={`/api/admin/artworks/${id}/action`} body={{ action: "approve_output", outputId: o.id }} size="sm" confirm="Approve this output and show it to the customer?">
                    Approve this version
                  </AdminPostButton>
                </div>
              )}
            </Card>
          );
        })}
      </div>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">Prompt (internal)</summary>
        <p className="mt-2 whitespace-pre-wrap">{gens.at(-1)?.prompt}</p>
      </details>
    </div>
  );
}
