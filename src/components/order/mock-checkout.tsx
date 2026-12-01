"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function MockCheckoutButtons({ sessionId, successUrl, cancelUrl }: { sessionId: string; successUrl: string; cancelUrl: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function settle(outcome: "paid" | "failed") {
    setBusy(outcome);
    await fetch("/api/dev/mock-payment", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId, outcome }) });
    window.location.assign(outcome === "paid" ? successUrl : cancelUrl);
  }
  return (
    <div className="mt-8 space-y-3">
      <Button size="lg" className="w-full" loading={busy === "paid"} onClick={() => settle("paid")}>
        Pay now (test)
      </Button>
      <Button size="lg" variant="secondary" className="w-full" loading={busy === "failed"} onClick={() => settle("failed")}>
        Simulate failed payment
      </Button>
      <a href={cancelUrl} className="block text-center text-sm text-muted underline">
        Cancel and go back
      </a>
    </div>
  );
}
