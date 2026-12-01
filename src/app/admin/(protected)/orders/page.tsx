import Link from "next/link";
import { OrderBadge } from "@/components/admin/status";
import { Card } from "@/components/ui/card";
import { cn, formatDateTime, formatPrice } from "@/lib/utils";
import { ORDER_STATUSES, type OrderStatus } from "@/server/db/schema";
import { contributionMargin } from "@/server/orders/pricing";
import { listOrders } from "@/server/orders/service";

export const dynamic = "force-dynamic";

const TABS: { key: string; label: string }[] = [
  { key: "active", label: "To fulfil" },
  { key: "all", label: "All" },
  { key: "delivered", label: "Delivered" },
  { key: "pending_payment", label: "Unpaid" },
];

export default async function AdminOrders({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "active" } = await searchParams;
  const filter = status === "all" ? undefined : status === "active" ? "active" : (ORDER_STATUSES as readonly string[]).includes(status) ? (status as OrderStatus) : "active";
  const list = await listOrders(filter);
  const all = await listOrders();
  const paid = all.filter((o) => o.paymentStatus === "paid");
  const revenue = paid.reduce((s, o) => s + o.totalCents, 0);
  const margins = paid.map((o) => contributionMargin({ ...o, paymentFeeCents: o.paymentFeeCents ?? 0 }));
  const margin = margins.reduce((s, m) => s + m.marginCents, 0);

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted">Paid orders</p>
          <p className="mt-1 text-2xl font-semibold">{paid.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted">Revenue</p>
          <p className="mt-1 text-2xl font-semibold">{formatPrice(revenue)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted">Contribution margin</p>
          <p className="mt-1 text-2xl font-semibold">{formatPrice(margin)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted">To fulfil</p>
          <p className="mt-1 text-2xl font-semibold">{all.filter((o) => ["paid", "approved", "printing", "ready", "on_hold"].includes(o.status)).length}</p>
        </Card>
      </div>
      <p className="mt-2 text-xs text-muted">Margin includes ad cost only where you entered it on the order.</p>

      <div className="mt-8 flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <Link key={t.key} href={`/admin/orders?status=${t.key}`} className={cn("rounded-full px-4 py-1.5 text-sm", status === t.key ? "bg-ink text-paper" : "bg-surface ring-1 ring-line")}>
            {t.label}
          </Link>
        ))}
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface">
        {list.length === 0 && <p className="p-6 text-sm text-muted">No orders here.</p>}
        <ul className="divide-y divide-line">
          {list.map((o) => (
            <li key={o.id}>
              <Link href={`/admin/orders/${o.id}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-4 px-4 py-3 hover:bg-paper/60 sm:grid-cols-[5rem_1fr_9rem_7rem_9rem]">
                <span className="font-mono text-sm">#{o.orderNumber}</span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {o.isGift && (
                      <span className="mr-1.5" title={`Gift${o.giftWrap ? " · wrap" : ""}${o.giftMessage ? " · message" : ""}${o.hidePrices ? " · hide prices" : ""}`}>
                        🎁
                      </span>
                    )}
                    {o.customerName}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {o.items[0]?.productName ?? "—"} · {o.deliveryMethodCode === "pickup" ? "Pickup" : "Delivery"}
                    {o.promoCode ? ` · ${o.promoCode}` : ""}
                    {o.giftCardId ? " · gift card" : ""}
                  </span>
                </span>
                <span className="hidden sm:block">
                  <OrderBadge status={o.status} />
                </span>
                <span className="text-right text-sm font-medium">{formatPrice(o.totalCents, o.currency)}</span>
                <span className="hidden text-right text-xs text-muted sm:block">{formatDateTime(o.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
