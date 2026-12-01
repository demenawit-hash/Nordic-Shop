"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";

export function AdminPostButton({
  url,
  body,
  children,
  confirm,
  ...props
}: { url: string; body: Record<string, unknown>; confirm?: string } & Omit<ButtonProps, "onClick">) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <Button
        {...props}
        loading={busy}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          setBusy(true);
          setError(null);
          const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
          if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "Failed");
          setBusy(false);
          router.refresh();
        }}
      >
        {children}
      </Button>
      {error && <span className="mt-1 text-xs text-danger">{error}</span>}
    </span>
  );
}

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      className="text-sm text-muted hover:text-ink"
      onClick={async () => {
        await fetch("/api/admin/logout", { method: "POST" });
        router.replace("/admin/login");
      }}
    >
      Sign out
    </button>
  );
}

type Feedback = { wasGift?: boolean; liked?: string; wouldBuyAgain?: boolean; source?: string; notes?: string };

/** Notes, ad cost and the post-order learning loop questions. */
export function OrderNotesForm({ orderId, adminNotes, adCostCents, feedback }: { orderId: string; adminNotes: string | null; adCostCents: number | null; feedback: Feedback | null }) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const f = new FormData(e.currentTarget);
        const ad = String(f.get("adCost") ?? "").trim();
        const tri = (k: string) => (f.get(k) === "yes" ? true : f.get(k) === "no" ? false : undefined);
        const fb: Feedback = {
          wasGift: tri("wasGift"),
          wouldBuyAgain: tri("wouldBuyAgain"),
          liked: (String(f.get("liked") ?? "") || undefined) as Feedback["liked"],
          source: String(f.get("source") ?? "").trim() || undefined,
          notes: String(f.get("fbNotes") ?? "").trim() || undefined,
        };
        await fetch(`/api/admin/orders/${orderId}/action`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "update",
            adminNotes: String(f.get("adminNotes") ?? "") || null,
            adCostCents: ad ? Math.round(Number(ad.replace(",", ".")) * 100) : null,
            feedback: fb,
          }),
        });
        setBusy(false);
        setSaved(true);
        router.refresh();
      }}
    >
      <div>
        <Label htmlFor="adminNotes">Internal notes</Label>
        <Textarea id="adminNotes" name="adminNotes" rows={3} defaultValue={adminNotes ?? ""} />
      </div>
      <div>
        <Label htmlFor="adCost">Attributed ad cost (€)</Label>
        <Input id="adCost" name="adCost" inputMode="decimal" defaultValue={adCostCents != null ? (adCostCents / 100).toFixed(2) : ""} placeholder="e.g. 12.50" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {(
          [
            ["wasGift", "Was it a gift?", feedback?.wasGift],
            ["wouldBuyAgain", "Would buy again?", feedback?.wouldBuyAgain],
          ] as const
        ).map(([name, label, val]) => (
          <div key={name}>
            <Label htmlFor={name}>{label}</Label>
            <select id={name} name={name} defaultValue={val === true ? "yes" : val === false ? "no" : ""} className="h-12 w-full rounded-xl border border-line bg-surface px-3">
              <option value="">—</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>
        ))}
        <div>
          <Label htmlFor="liked">Reaction</Label>
          <select id="liked" name="liked" defaultValue={feedback?.liked ?? ""} className="h-12 w-full rounded-xl border border-line bg-surface px-3">
            <option value="">—</option>
            <option value="loved">Loved it</option>
            <option value="liked">Liked it</option>
            <option value="neutral">Neutral</option>
            <option value="disliked">Disliked</option>
          </select>
        </div>
      </div>
      <div>
        <Label htmlFor="source">How did they find us?</Label>
        <Input id="source" name="source" defaultValue={feedback?.source ?? ""} />
      </div>
      <div>
        <Label htmlFor="fbNotes">What they said (what made them buy, what almost stopped them…)</Label>
        <Textarea id="fbNotes" name="fbNotes" rows={3} defaultValue={feedback?.notes ?? ""} />
      </div>
      <Button type="submit" variant="secondary" loading={busy}>
        {saved ? "Saved" : "Save"}
      </Button>
    </form>
  );
}
