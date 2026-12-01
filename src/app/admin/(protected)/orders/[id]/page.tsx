import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPostButton, OrderNotesForm } from "@/components/admin/actions";
import { ArtworkBadge, OrderBadge } from "@/components/admin/status";
import { buttonClasses } from "@/components/ui/button";
import { Alert, Badge, Card } from "@/components/ui/card";
import { formatDateTime, formatPrice } from "@/lib/utils";
import { getDb } from "@/server/db/client";
import { artworks, generationOutputs, orderEvents, orders } from "@/server/db/schema";
import { contributionMargin } from "@/server/orders/pricing";
import { ADMIN_ACTIONS, availableActions } from "@/server/orders/state";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";

export default async function AdminOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, id), with: { items: { with: { output: true, variant: true } }, shipment: true, affiliatePartner: true, commission: true, giftCard: true } });
  if (!order) notFound();
  const item = order.items[0];
  const art = item ? await db.query.artworks.findFirst({ where: eq(artworks.id, item.artworkId), with: { pet: true, character: true } }) : null;
  const events = await db.query.orderEvents.findMany({ where: eq(orderEvents.orderId, id), orderBy: desc(orderEvents.createdAt) });
  const storage = getStorage();
  const pinnedPreview = item?.output.previewKey ? await storage.signedUrl(item.output.previewKey, 900) : null;
  const petPhoto = art?.pet.imageKey ? await storage.signedUrl(art.pet.imageKey, 900) : null;
  const currentOutput = art?.selectedOutputId && art.selectedOutputId !== item?.generationOutputId ? await db.query.generationOutputs.findFirst({ where: eq(generationOutputs.id, art.selectedOutputId) }) : null;
  const actions = availableActions(order.status, order.shipment?.status ?? null, order.deliveryMethodCode);
  const m = contributionMargin({ ...order, paymentFeeCents: order.paymentFeeCents ?? 0 });
  const paid = order.paymentStatus === "paid";
  const addr = order.deliveryAddress;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/orders" className="text-sm text-muted hover:text-ink">
          ← Orders
        </Link>
        <h1 className="text-3xl">Order #{order.orderNumber}</h1>
        <OrderBadge status={order.status} />
        {order.shipment && <Badge>shipment: {order.shipment.status.replaceAll("_", " ")}</Badge>}
      </div>

      {order.affiliatePartner && (
        <Alert>
          Referred by{" "}
          <Link href={`/admin/affiliates/${order.affiliatePartner.id}`} className="font-medium text-accent underline">
            {order.affiliatePartner.businessName}
          </Link>{" "}
          ({(order.affiliateCommissionBps ?? 0) / 100}% at the time of the order) ·{" "}
          {order.commission
            ? `commission ${formatPrice(order.commission.commissionCents, order.commission.currency)}, ${order.commission.status}`
            : "no commission until the order is paid"}
        </Alert>
      )}
      {order.isGift && (
        <div className="rounded-2xl border-2 border-accent/60 bg-blush/60 p-5">
          <h2 className="font-sans text-base font-semibold">🎁 Gift order: pack accordingly</h2>
          <ul className="mt-3 space-y-1.5 text-sm">
            <li>
              <span className="text-muted">Gift wrapping: </span>
              <strong>{order.giftWrap ? `yes${order.giftWrapCents > 0 ? ` (paid ${formatPrice(order.giftWrapCents, order.currency)})` : " (free)"}` : "no"}</strong>
            </li>
            <li>
              <span className="text-muted">Delivery note: </span>
              <strong>{order.hidePrices ? "hide prices" : "prices may be shown"}</strong>
            </li>
            <li>
              <span className="text-muted">Message for the card: </span>
              {order.giftMessage ? <span className="mt-1 block whitespace-pre-wrap rounded-xl bg-surface p-3 font-serif text-base italic ring-1 ring-line">“{order.giftMessage}”</span> : <strong>none</strong>}
            </li>
          </ul>
        </div>
      )}
      {order.giftCard && (
        <Alert>
          Paid with gift card <span className="font-mono">{order.giftCard.code}</span> ({order.giftCard.variantSku.replace(/^PRINT-/, "")}, card status {order.giftCard.status}) · credit{" "}
          {formatPrice(order.giftCardCreditCents, order.currency)}
          {order.totalCents > 0 ? ` · customer paid ${formatPrice(order.totalCents, order.currency)}` : ""}
        </Alert>
      )}
      {order.status === "on_hold" && <Alert tone="danger">On hold — check the timeline below (e.g. a payment amount mismatch) before continuing.</Alert>}
      {currentOutput && (
        <Alert>
          The artwork was regenerated after this order was paid. The order still prints the version the customer paid for.{" "}
          <AdminPostButton url={`/api/admin/orders/${id}/action`} body={{ action: "repin" }} variant="secondary" size="sm" confirm="Print the NEW version for this order? Make sure the customer approved it.">
            Use the new version
          </AdminPostButton>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <h2 className="font-sans text-base font-semibold">Artwork</h2>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <figure>
              {pinnedPreview ? <img src={pinnedPreview} alt="Paid artwork (preview)" className="w-full rounded-md ring-1 ring-line" /> : <div className="aspect-[297/420] bg-paper" />}
              <figcaption className="mt-1 text-xs text-muted">Paid version (preview)</figcaption>
            </figure>
            <figure>
              {petPhoto && <img src={petPhoto} alt="Customer's original photo" className="w-full rounded-md ring-1 ring-line" />}
              <figcaption className="mt-1 text-xs text-muted">Original photo{art?.pet.name ? ` · ${art.pet.name}` : ""}</figcaption>
            </figure>
          </div>
          {art && (
            <p className="mt-4 flex items-center gap-2 text-sm">
              {art.character.name} · <ArtworkBadge status={art.status} /> ·{" "}
              <Link href={`/admin/artworks/${art.id}`} className="text-accent underline">
                generation details
              </Link>
            </p>
          )}
          {item && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {paid ? (
                <a href={`/api/admin/orders/${id}/print`} className={buttonClasses("primary", "md")}>
                  Download print master
                </a>
              ) : (
                <span className="text-sm text-muted">Print file available once paid.</span>
              )}
              <span className="text-xs text-muted">
                {item.variant.name} · {item.output.printWidth}×{item.output.printHeight}px · {item.output.printDpi} DPI effective · sha {item.printSha256.slice(0, 10)}
              </span>
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="font-sans text-base font-semibold">Next step</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              {actions.length === 0 && <span className="text-sm text-muted">No actions available.</span>}
              {actions.map((a) => (
                <AdminPostButton
                  key={a}
                  url={`/api/admin/orders/${id}/action`}
                  body={{ action: a }}
                  size="sm"
                  variant={["hold", "cancel", "mark_refunded"].includes(a) ? "secondary" : "primary"}
                  confirm={a === "mark_refunded" ? "Only mark refunded after issuing the refund in the Stripe dashboard." : a === "cancel" ? "Cancel this order?" : undefined}
                >
                  {ADMIN_ACTIONS[a].label}
                </AdminPostButton>
              ))}
            </div>
          </Card>

          <Card>
            <h2 className="font-sans text-base font-semibold">Customer & delivery</h2>
            <dl className="mt-3 space-y-1.5 text-sm">
              <div>
                <dt className="inline text-muted">Name: </dt>
                <dd className="inline">{order.customerName}</dd>
              </div>
              <div>
                <dt className="inline text-muted">Email: </dt>
                <dd className="inline">
                  <a href={`mailto:${order.customerEmail}`} className="underline">
                    {order.customerEmail}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="inline text-muted">Phone: </dt>
                <dd className="inline">
                  <a href={`tel:${order.customerPhone}`} className="underline">
                    {order.customerPhone}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="inline text-muted">Method: </dt>
                <dd className="inline">{order.deliveryMethodCode === "pickup" ? "Pickup" : "Home delivery"}</dd>
              </div>
              {addr && (
                <div>
                  <dt className="text-muted">Address:</dt>
                  <dd>
                    {addr.line1}
                    {addr.line2 ? `, ${addr.line2}` : ""}
                    <br />
                    {addr.postalCode} {addr.city}, {addr.country}
                    {addr.notes && <span className="mt-1 block text-ink-soft">Note: {addr.notes}</span>}
                  </dd>
                </div>
              )}
            </dl>
          </Card>

          <Card>
            <h2 className="font-sans text-base font-semibold">Economics</h2>
            <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
              {order.discountCents > 0 && (
                <>
                  <dt className="text-muted">Promo {order.promoCode}</dt>
                  <dd className="text-right">−{formatPrice(order.discountCents)} (before revenue)</dd>
                </>
              )}
              {order.giftCardCreditCents > 0 && (
                <>
                  <dt className="text-muted">Gift card</dt>
                  <dd className="text-right">−{formatPrice(order.giftCardCreditCents)} (prepaid, before revenue)</dd>
                </>
              )}
              <dt className="text-muted">Revenue</dt>
              <dd className="text-right">{formatPrice(order.totalCents)}</dd>
              <dt className="text-muted">AI generation</dt>
              <dd className="text-right">−{formatPrice(Math.round(order.aiCostCents))}</dd>
              <dt className="text-muted">Printing & packaging</dt>
              <dd className="text-right">−{formatPrice(order.productCostCents)}</dd>
              <dt className="text-muted">Delivery</dt>
              <dd className="text-right">−{formatPrice(order.deliveryCostCents)}</dd>
              <dt className="text-muted">Payment fee (est.)</dt>
              <dd className="text-right">−{formatPrice(order.paymentFeeCents ?? 0)}</dd>
              <dt className="text-muted">Advertising</dt>
              <dd className="text-right">{order.adCostCents != null ? `−${formatPrice(order.adCostCents)}` : "not entered"}</dd>
              <dt className="border-t border-line pt-1 font-semibold">Contribution</dt>
              <dd className="border-t border-line pt-1 text-right font-semibold">
                {formatPrice(m.marginCents)} ({Math.round(m.marginPct * 100)}%)
              </dd>
            </dl>
            {order.utm && <p className="mt-3 break-all text-xs text-muted">Source: {Object.entries(order.utm).map(([k, v]) => `${k}=${v}`).join(" · ")}</p>}
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="font-sans text-base font-semibold">Notes & customer learning</h2>
          <div className="mt-4">
            <OrderNotesForm orderId={id} adminNotes={order.adminNotes} adCostCents={order.adCostCents} feedback={order.feedback ?? null} />
          </div>
        </Card>
        <Card>
          <h2 className="font-sans text-base font-semibold">Timeline</h2>
          <ol className="mt-4 space-y-2 text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex justify-between gap-4">
                <span>
                  {e.type.replaceAll("_", " ")} <span className="text-xs text-muted">· {e.actor}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{formatDateTime(e.createdAt)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-muted">
            Created {formatDateTime(order.createdAt)} · Paid {formatDateTime(order.paidAt)} · Delivered {formatDateTime(order.deliveredAt)}
          </p>
          {order.checkoutSessionId && <p className="mt-1 break-all font-mono text-[11px] text-muted">{order.checkoutSessionId}</p>}
        </Card>
      </div>
    </div>
  );
}
