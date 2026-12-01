import Link from "next/link";
import { Badge, Card } from "@/components/ui/card";
import { formatDateTime, formatPrice } from "@/lib/utils";
import { listGiftCards } from "@/server/gift-cards/service";

export const dynamic = "force-dynamic";

const TONE = { pending_payment: "neutral", active: "success", reserved: "warning", redeemed: "info", cancelled: "neutral" } as const;
const LABEL = { pending_payment: "awaiting payment", active: "unused", reserved: "held by unpaid order", redeemed: "used", cancelled: "not paid" } as const;

export default async function AdminGiftCards() {
  const cards = await listGiftCards();
  const now = new Date();
  const paid = cards.filter((c) => c.paidAt);
  const sold = paid.reduce((s, c) => s + c.priceCents, 0);
  const outstanding = paid.filter((c) => (c.status === "active" || c.status === "reserved") && (!c.expiresAt || c.expiresAt > now));
  return (
    <div className="space-y-6">
      <h1 className="text-3xl">Gift cards</h1>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">Sold</p>
          <p className="mt-1 text-2xl font-semibold">
            {paid.length} · {formatPrice(sold)}
          </p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">Not used yet</p>
          <p className="mt-1 text-2xl font-semibold">
            {outstanding.length} · {formatPrice(outstanding.reduce((s, c) => s + c.priceCents, 0))}
          </p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">Used</p>
          <p className="mt-1 text-2xl font-semibold">{paid.filter((c) => c.status === "redeemed").length}</p>
        </Card>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        {cards.length === 0 && <p className="p-6 text-sm text-muted">No gift cards yet.</p>}
        {cards.length > 0 && (
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-muted">
              <tr className="border-b border-line">
                <th className="px-4 py-2">Code</th>
                <th className="px-4 py-2">Covers</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Buyer → recipient</th>
                <th className="px-4 py-2">Delivery</th>
                <th className="px-4 py-2">Bought · expires</th>
                <th className="px-4 py-2">Order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {cards.map((c) => {
                const expired = c.expiresAt && c.expiresAt <= now && c.status === "active";
                return (
                  <tr key={c.id} className={c.status === "cancelled" || c.status === "pending_payment" ? "text-muted" : undefined}>
                    <td className="px-4 py-2.5 font-mono">{c.code ?? "—"}</td>
                    <td className="px-4 py-2.5">
                      {c.variantSku.replace(/^PRINT-/, "")} · {formatPrice(c.priceCents, c.currency)}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={expired ? "danger" : TONE[c.status]}>{expired ? "expired" : LABEL[c.status]}</Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="block">
                        {c.buyerName} → {c.recipientName}
                      </span>
                      <span className="block text-xs text-muted">{c.buyerEmail}</span>
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {c.delivery === "buyer_pdf" ? "PDF to buyer" : `Email ${c.recipientEmail} on ${c.sendOn}`}
                      <span className="block text-muted">{c.sentAt ? `sent ${formatDateTime(c.sentAt)}` : c.paidAt ? "not sent yet" : ""}</span>
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {formatDateTime(c.paidAt ?? c.createdAt)}
                      <span className="block text-muted">{c.expiresAt ? `until ${formatDateTime(c.expiresAt)}` : ""}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      {c.orderId ? (
                        <Link href={`/admin/orders/${c.orderId}`} className="text-accent underline">
                          view
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
