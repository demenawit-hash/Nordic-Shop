import { AdminPostButton } from "@/components/admin/actions";
import { PromoCodeForm } from "@/components/admin/promo-codes";
import { Badge, Card } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";
import { MAX_PERCENT_OFF } from "@/server/orders/pricing";
import { listPromoCodes } from "@/server/promo/service";

export const dynamic = "force-dynamic";

export default async function AdminPromoCodes() {
  const codes = await listPromoCodes();
  const now = new Date();
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
      <Card>
        <h1 className="font-sans text-base font-semibold">New promo code</h1>
        <div className="mt-4">
          <PromoCodeForm maxPercent={MAX_PERCENT_OFF} />
        </div>
      </Card>

      <div>
        <h2 className="font-sans text-base font-semibold">Promo codes</h2>
        <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface">
          {codes.length === 0 && <p className="p-6 text-sm text-muted">No promo codes yet.</p>}
          <ul className="divide-y divide-line">
            {codes.map((c) => {
              const expired = c.expiresAt != null && c.expiresAt <= now;
              const usedUp = c.maxRedemptions != null && c.redemptionCount >= c.maxRedemptions;
              const state = !c.active ? "inactive" : expired ? "expired" : usedUp ? "used up" : "active";
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="font-mono font-medium">{c.code}</span>
                      <span className="font-semibold">−{c.percentOff}%</span>
                      <Badge tone={state === "active" ? "success" : "neutral"}>{state}</Badge>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted">
                      Used {c.redemptionCount}
                      {c.maxRedemptions != null ? ` / ${c.maxRedemptions}` : ""} · {c.expiresAt ? `until ${formatDateTime(c.expiresAt)}` : "no expiry"} · created {formatDateTime(c.createdAt)}
                      {c.note ? ` · ${c.note}` : ""}
                    </span>
                  </span>
                  <AdminPostButton
                    url={`/api/admin/promo-codes/${c.id}`}
                    body={{ active: !c.active }}
                    size="sm"
                    variant="secondary"
                    confirm={c.active ? `Deactivate ${c.code}? Customers won't be able to use it.` : undefined}
                  >
                    {c.active ? "Deactivate" : "Activate"}
                  </AdminPostButton>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="mt-2 text-xs text-muted">Uses count paid orders only. Deactivating a code doesn&apos;t change orders that already used it.</p>
      </div>
    </div>
  );
}
