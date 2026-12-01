import Link from "next/link";
import { CopyLinkButton, PartnerForm } from "@/components/admin/affiliates";
import { Badge, Card } from "@/components/ui/card";
import { formatPrice } from "@/lib/utils";
import { affiliateLink, listPartnersWithStats } from "@/server/affiliates/service";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

const pct = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(1)}%`);

export default async function AdminAffiliates() {
  const partners = await listPartnersWithStats();
  const sum = (k: "clicks" | "orders" | "revenueCents" | "commissionCents" | "pendingCents" | "paidCents") => partners.reduce((s, p) => s + p.stats[k], 0);
  const clicks = sum("clicks");
  const orders = sum("orders");
  const totals = [
    { label: "Active partners", value: String(partners.filter((p) => p.active).length) },
    { label: "Clicks", value: String(clicks) },
    { label: "Paid orders", value: String(orders) },
    { label: "Conversion", value: pct(clicks ? orders / clicks : null) },
    { label: "Revenue", value: formatPrice(sum("revenueCents")) },
    { label: "Commission owed", value: formatPrice(sum("pendingCents")) },
    { label: "Commission paid", value: formatPrice(sum("paidCents")) },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl">Affiliate partners</h1>
        <p className="mt-1 text-sm text-muted">
          Customers who arrive through a partner&apos;s link are credited to that partner for {getEnv().AFFILIATE_ATTRIBUTION_DAYS} days (the most recent link wins). Only paid orders earn commission.
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {totals.map((t) => (
          <div key={t.label} className="rounded-2xl border border-line bg-surface p-4">
            <dt className="text-xs text-muted">{t.label}</dt>
            <dd className="mt-1 text-xl font-semibold">{t.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <h2 className="font-sans text-base font-semibold">Partners, by revenue</h2>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
            {partners.length === 0 ? (
              <p className="p-6 text-sm text-muted">No partners yet. Add your first one with the form.</p>
            ) : (
              <table className="w-full min-w-[44rem] text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-muted">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2">Partner</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Clicks</th>
                    <th className="px-3 py-2 text-right">Orders</th>
                    <th className="px-3 py-2 text-right">Conv.</th>
                    <th className="px-3 py-2 text-right">Revenue</th>
                    <th className="px-3 py-2 text-right">Owed</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {partners.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3">
                        <Link href={`/admin/affiliates/${p.id}`} className="font-medium text-accent underline">
                          {p.businessName}
                        </Link>
                        {!p.active && (
                          <Badge className="ml-2" tone="neutral">
                            inactive
                          </Badge>
                        )}
                        <span className="block font-mono text-xs text-muted">?ref={p.code}</span>
                      </td>
                      <td className="px-3 py-3 text-right">{p.commissionBps / 100}%</td>
                      <td className="px-3 py-3 text-right">{p.stats.clicks}</td>
                      <td className="px-3 py-3 text-right">{p.stats.orders}</td>
                      <td className="px-3 py-3 text-right">{pct(p.stats.conversionRate)}</td>
                      <td className="px-3 py-3 text-right">{formatPrice(p.stats.revenueCents)}</td>
                      <td className="px-3 py-3 text-right font-semibold">{formatPrice(p.stats.pendingCents)}</td>
                      <td className="px-3 py-3 text-right">
                        <CopyLinkButton link={affiliateLink(p.code)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
        <Card>
          <h2 className="font-sans text-base font-semibold">New partner</h2>
          <div className="mt-4">
            <PartnerForm />
          </div>
        </Card>
      </div>
    </div>
  );
}
