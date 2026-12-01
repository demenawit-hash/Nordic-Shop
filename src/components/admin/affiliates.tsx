"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AdminPostButton } from "@/components/admin/actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { formatPrice } from "@/lib/utils";

type PartnerValues = {
  id?: string;
  businessName: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  commissionBps: number;
  notes: string | null;
};

/** Create (no `partner`) or edit a partner. The link code is fixed once created. */
export function PartnerForm({ partner }: { partner?: PartnerValues }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const editing = !!partner?.id;
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        const str = (k: string) => String(f.get(k) ?? "").trim();
        setBusy(true);
        setError(null);
        setDone(null);
        const body: Record<string, unknown> = {
          businessName: str("businessName"),
          contactName: str("contactName") || null,
          email: str("email") || null,
          phone: str("phone") || null,
          location: str("location") || null,
          commissionPercent: Number(str("commissionPercent")),
          notes: str("notes") || null,
        };
        if (!editing) body.codePrefix = str("codePrefix") || null;
        const res = await fetch(editing ? `/api/admin/affiliates/${partner!.id}` : "/api/admin/affiliates", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = await res.json().catch(() => ({}));
        setBusy(false);
        if (!res.ok) {
          setError(json.error ?? "Failed");
          return;
        }
        if (editing) {
          setDone("Saved.");
          router.refresh();
        } else {
          form.reset();
          router.push(`/admin/affiliates/${json.id}`);
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor="businessName">Business name</Label>
          <Input id="businessName" name="businessName" required minLength={2} maxLength={120} defaultValue={partner?.businessName} placeholder="Ruff Ruff Trimmaamo" />
        </div>
        <div>
          <Label htmlFor="contactName">Contact person</Label>
          <Input id="contactName" name="contactName" maxLength={120} defaultValue={partner?.contactName ?? ""} />
        </div>
        <div>
          <Label htmlFor="commissionPercent">Commission (%)</Label>
          <Input id="commissionPercent" name="commissionPercent" type="number" required min={0} max={100} step={0.01} defaultValue={partner ? partner.commissionBps / 100 : 20} />
        </div>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" maxLength={200} defaultValue={partner?.email ?? ""} />
        </div>
        <div>
          <Label htmlFor="phone">Phone</Label>
          <Input id="phone" name="phone" type="tel" maxLength={40} defaultValue={partner?.phone ?? ""} />
        </div>
        <div className={editing ? "sm:col-span-2" : undefined}>
          <Label htmlFor="location">Location</Label>
          <Input id="location" name="location" maxLength={120} defaultValue={partner?.location ?? ""} placeholder="Jyväskylä" />
        </div>
        {!editing && (
          <div>
            <Label htmlFor="codePrefix">Link name (optional)</Label>
            <Input id="codePrefix" name="codePrefix" maxLength={24} pattern="[A-Za-z0-9äöåÄÖÅ \-]*" placeholder="ruffruff" autoComplete="off" />
          </div>
        )}
      </div>
      <div>
        <Label htmlFor="notes">Notes (optional)</Label>
        <Textarea id="notes" name="notes" rows={2} maxLength={1000} defaultValue={partner?.notes ?? ""} />
      </div>
      <p className="text-xs text-muted">
        {editing
          ? "A new commission rate applies to orders placed from now on. Earlier commissions keep the rate they were created with."
          : "The link gets the link name (or business name) plus a random suffix, e.g. ruffruff-k7q2m, so it can't be guessed. It can't be changed later."}
      </p>
      <FieldError>{error}</FieldError>
      {done && <p className="text-sm text-success">{done}</p>}
      <Button type="submit" loading={busy}>
        {editing ? "Save changes" : "Create partner"}
      </Button>
    </form>
  );
}

export function CopyLinkButton({ link, size = "sm" }: { link: string; size?: "sm" | "md" }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size={size}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(link);
        } catch {
          window.prompt("Copy the link:", link);
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? "Copied ✓" : "Copy link"}
    </Button>
  );
}

type Commission = {
  id: string;
  orderId: string;
  orderNumber: number;
  orderDate: string;
  orderTotalCents: number;
  baseCents: number;
  commissionBps: number;
  commissionCents: number;
  currency: string;
  status: "pending" | "approved" | "paid" | "reversed";
  paidAt: string | null;
  reversalReason: string | null;
  orderStatus: string;
};

const TONE = { pending: "warning", approved: "info", paid: "success", reversed: "danger" } as const;

/** Commissions with approve/reverse actions and a payout form for the selected unpaid ones. */
export function CommissionsTable({ partnerId, commissions }: { partnerId: string; commissions: Commission[] }) {
  const router = useRouter();
  const unpaid = useMemo(() => commissions.filter((c) => c.status === "pending" || c.status === "approved"), [commissions]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (c: number, cur = "EUR") => formatPrice(c, cur);
  const total = unpaid.filter((c) => selected.has(c.id)).reduce((s, c) => s + c.commissionCents, 0);
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (commissions.length === 0) return <p className="p-6 text-sm text-muted">No paid orders through this partner yet.</p>;

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted">
            <tr className="border-b border-line">
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Select all unpaid"
                  disabled={unpaid.length === 0}
                  checked={unpaid.length > 0 && unpaid.every((c) => selected.has(c.id))}
                  onChange={(e) => setSelected(new Set(e.target.checked ? unpaid.map((c) => c.id) : []))}
                />
              </th>
              <th className="px-3 py-2">Order</th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2 text-right">Order total</th>
              <th className="px-3 py-2 text-right">Rate</th>
              <th className="px-3 py-2 text-right">Commission</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {commissions.map((c) => {
              const payable = c.status === "pending" || c.status === "approved";
              return (
                <tr key={c.id} className={c.status === "reversed" ? "text-muted" : undefined}>
                  <td className="px-3 py-2.5">
                    {payable && <input type="checkbox" aria-label={`Select order #${c.orderNumber}`} checked={selected.has(c.id)} onChange={() => toggle(c.id)} />}
                  </td>
                  <td className="px-3 py-2.5">
                    <Link href={`/admin/orders/${c.orderId}`} className="font-medium text-accent underline">
                      #{c.orderNumber}
                    </Link>
                    <span className="ml-2 text-xs text-muted">{c.orderStatus.replaceAll("_", " ")}</span>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{new Date(c.orderDate).toLocaleDateString("en-GB")}</td>
                  <td className="px-3 py-2.5 text-right">{money(c.orderTotalCents, c.currency)}</td>
                  <td className="px-3 py-2.5 text-right">{c.commissionBps / 100}%</td>
                  <td className={`px-3 py-2.5 text-right font-semibold ${c.status === "reversed" ? "line-through" : ""}`}>{money(c.commissionCents, c.currency)}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={TONE[c.status]}>{c.status}</Badge>
                    {c.paidAt && <span className="ml-1.5 text-xs text-muted">{new Date(c.paidAt).toLocaleDateString("en-GB")}</span>}
                    {c.reversalReason && <span className="mt-0.5 block max-w-[16rem] text-xs text-muted">{c.reversalReason}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    {c.status === "pending" && (
                      <AdminPostButton url={`/api/admin/affiliate-commissions/${c.id}`} body={{ action: "approve" }} size="sm" variant="secondary">
                        Approve
                      </AdminPostButton>
                    )}
                    {c.status === "approved" && (
                      <AdminPostButton url={`/api/admin/affiliate-commissions/${c.id}`} body={{ action: "unapprove" }} size="sm" variant="ghost">
                        Un-approve
                      </AdminPostButton>
                    )}
                    {c.status !== "reversed" && (
                      <AdminPostButton
                        url={`/api/admin/affiliate-commissions/${c.id}`}
                        body={{ action: "reverse" }}
                        size="sm"
                        variant="ghost"
                        confirm={`Reverse the commission for order #${c.orderNumber}? It will no longer count as earned.${c.status === "paid" ? " It has already been paid: deduct it from a later payout." : ""}`}
                      >
                        Reverse
                      </AdminPostButton>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {unpaid.length > 0 && (
        <form
          className="mt-2 flex flex-wrap items-end gap-3 border-t border-line p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (selected.size === 0) {
              setError("Select the commissions you paid.");
              return;
            }
            if (!window.confirm(`Record a payment of ${money(total)} to this partner for ${selected.size} order(s)?`)) return;
            setBusy(true);
            setError(null);
            const res = await fetch(`/api/admin/affiliates/${partnerId}/payouts`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                commissionIds: [...selected],
                // Noon local time, so the chosen day survives the time zone conversion.
                paidAt: new Date(`${String(f.get("paidAt"))}T12:00:00`).toISOString(),
                note: String(f.get("note") ?? "").trim() || null,
              }),
            });
            setBusy(false);
            if (!res.ok) {
              setError((await res.json().catch(() => ({}))).error ?? "Failed");
              return;
            }
            setSelected(new Set());
            router.refresh();
          }}
        >
          <div>
            <Label htmlFor="paidAt">Paid on</Label>
            <Input id="paidAt" name="paidAt" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} className="h-11" />
          </div>
          <div className="min-w-48 flex-1">
            <Label htmlFor="note">Payment note</Label>
            <Input id="note" name="note" maxLength={500} placeholder="Bank transfer, ref. 1234" className="h-11" />
          </div>
          <Button type="submit" loading={busy} disabled={selected.size === 0}>
            Mark {selected.size || ""} paid{selected.size ? ` · ${money(total)}` : ""}
          </Button>
          <FieldError>{error}</FieldError>
        </form>
      )}
    </div>
  );
}
