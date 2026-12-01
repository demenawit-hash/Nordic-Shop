"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";

/** Creates a percentage promo code. */
export function PromoCodeForm({ maxPercent }: { maxPercent: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        setBusy(true);
        setError(null);
        setCreated(null);
        const f = new FormData(form);
        const str = (k: string) => String(f.get(k) ?? "").trim();
        const code = str("code").toUpperCase();
        const expires = str("expiresAt");
        const res = await fetch("/api/admin/promo-codes", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            code,
            percentOff: Number(str("percentOff")),
            maxRedemptions: str("maxRedemptions") ? Number(str("maxRedemptions")) : null,
            // The code works through the whole chosen day, in the admin's time zone.
            expiresAt: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
            note: str("note") || null,
          }),
        });
        setBusy(false);
        if (!res.ok) {
          setError((await res.json().catch(() => ({}))).error ?? "Failed");
          return;
        }
        form.reset();
        setCreated(code);
        router.refresh();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="code">Code</Label>
          <Input id="code" name="code" required minLength={3} maxLength={32} pattern="[A-Za-z0-9_\-]+" placeholder="SUMMER20" className="font-mono uppercase" autoComplete="off" />
        </div>
        <div>
          <Label htmlFor="percentOff">Discount (%)</Label>
          <Input id="percentOff" name="percentOff" type="number" required min={1} max={maxPercent} step={1} placeholder="20" />
        </div>
        <div>
          <Label htmlFor="maxRedemptions">Max uses (optional)</Label>
          <Input id="maxRedemptions" name="maxRedemptions" type="number" min={1} step={1} placeholder="Unlimited" />
        </div>
        <div>
          <Label htmlFor="expiresAt">Valid until (optional)</Label>
          <Input id="expiresAt" name="expiresAt" type="date" />
        </div>
      </div>
      <div>
        <Label htmlFor="note">Note (optional)</Label>
        <Input id="note" name="note" maxLength={200} placeholder="e.g. Instagram campaign, October" />
      </div>
      <p className="text-xs text-muted">Takes the percentage off the print price (not delivery). Up to {maxPercent}%: 100% makes the print free (an order with free delivery skips payment). Otherwise the total never goes below €0.50, Stripe&apos;s minimum charge.</p>
      <FieldError>{error}</FieldError>
      {created && <p className="text-sm text-success">Created {created}.</p>}
      <Button type="submit" loading={busy}>
        Create promo code
      </Button>
    </form>
  );
}
