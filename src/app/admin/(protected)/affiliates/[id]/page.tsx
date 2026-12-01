import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPostButton } from "@/components/admin/actions";
import { CommissionsTable, CopyLinkButton, PartnerForm } from "@/components/admin/affiliates";
import { Badge, Card } from "@/components/ui/card";
import { formatDateTime, formatPrice } from "@/lib/utils";
import { affiliateLink, getPartnerDetail } from "@/server/affiliates/service";

export const dynamic = "force-dynamic";

export default async function AdminAffiliate({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const detail = await getPartnerDetail(id);
  if (!detail) notFound();
  const { partner: p, stats: s } = detail;
  const link = affiliateLink(p.code);
  const tiles = [
    { label: "Clicks", value: String(s.clicks), hint: `${detail.clicksLast30Days} in the last 30 days` },
    { label: "Paid orders", value: String(s.orders) },
    { label: "Conversion", value: s.conversionRate == null ? "—" : `${(s.conversionRate * 100).toFixed(1)}%` },
    { label: "Revenue", value: formatPrice(s.revenueCents) },
    { label: "Commission earned", value: formatPrice(s.commissionCents) },
    { label: "Owed (pending + approved)", value: formatPrice(s.pendingCents) },
    { label: "Paid out", value: formatPrice(s.paidCents) },
    ...(s.owedBackCents > 0 ? [{ label: "Paid, then refunded", value: formatPrice(s.owedBackCents), hint: "Deduct from a later payout" }] : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/affiliates" className="text-sm text-muted hover:text-ink">
          ← Affiliates
        </Link>
        <h1 className="text-3xl">{p.businessName}</h1>
        <Badge tone={p.active ? "success" : "neutral"}>{p.active ? "active" : "inactive"}</Badge>
        <span className="ml-auto">
          <AdminPostButton
            url={`/api/admin/affiliates/${p.id}/active`}
            body={{ active: !p.active }}
            size="sm"
            variant="secondary"
            confirm={p.active ? `Deactivate ${p.businessName}? Their link stops crediting new orders. Existing commissions are kept.` : undefined}
          >
            {p.active ? "Deactivate" : "Activate"}
          </AdminPostButton>
        </span>
      </div>

      <Card className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">Affiliate link · {p.commissionBps / 100}% commission</p>
          <p className="mt-1 break-all font-mono text-sm">{link}</p>
        </div>
        <CopyLinkButton link={link} size="md" />
      </Card>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-2xl border border-line bg-surface p-4">
            <dt className="text-xs text-muted">{t.label}</dt>
            <dd className="mt-1 text-xl font-semibold">{t.value}</dd>
            {"hint" in t && t.hint && <dd className="text-xs text-muted">{t.hint}</dd>}
          </div>
        ))}
      </dl>

      <section>
        <h2 className="font-sans text-base font-semibold">Orders and commissions</h2>
        <p className="mt-1 text-xs text-muted">Select unpaid commissions and record the payment once you&apos;ve paid the partner. Refunds and cancellations reverse the commission automatically.</p>
        <div className="mt-3 rounded-2xl border border-line bg-surface">
          <CommissionsTable
            partnerId={p.id}
            commissions={detail.commissions.map((c) => ({
              id: c.id,
              orderId: c.orderId,
              orderNumber: c.orderNumber,
              orderDate: c.orderDate.toISOString(),
              orderTotalCents: c.orderTotalCents,
              baseCents: c.baseCents,
              commissionBps: c.commissionBps,
              commissionCents: c.commissionCents,
              currency: c.currency,
              status: c.status,
              paidAt: c.paidAt?.toISOString() ?? null,
              reversalReason: c.reversalReason,
              orderStatus: c.order.status,
            }))}
          />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="font-sans text-base font-semibold">Payment history</h2>
          {detail.payouts.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No payments recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line text-sm">
              {detail.payouts.map((po) => (
                <li key={po.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
                  <span>
                    <strong>{formatPrice(po.amountCents)}</strong> on {po.paidAt.toLocaleDateString("en-GB")}
                    {po.note && <span className="block text-xs text-muted">{po.note}</span>}
                  </span>
                  <span className="text-xs text-muted">recorded by {po.recordedBy}</span>
                </li>
              ))}
            </ul>
          )}
          {detail.unpaidOrders.length > 0 && (
            <>
              <h3 className="mt-6 font-sans text-sm font-semibold">Referred orders not paid</h3>
              <p className="text-xs text-muted">Abandoned, failed or cancelled checkouts. They earn no commission.</p>
              <ul className="mt-2 divide-y divide-line text-sm">
                {detail.unpaidOrders.map((o) => (
                  <li key={o.id} className="flex justify-between gap-2 py-2">
                    <Link href={`/admin/orders/${o.id}`} className="text-accent underline">
                      #{o.orderNumber}
                    </Link>
                    <span className="text-muted">
                      {o.status.replaceAll("_", " ")} · {formatPrice(o.totalCents, o.currency)} · {formatDateTime(o.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
        <Card>
          <h2 className="font-sans text-base font-semibold">Partner details</h2>
          <p className="mt-1 text-xs text-muted">Added {formatDateTime(p.createdAt)}</p>
          <div className="mt-4">
            <PartnerForm partner={p} />
          </div>
        </Card>
      </div>
    </div>
  );
}
