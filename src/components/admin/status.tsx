import { Badge } from "@/components/ui/card";

const ORDER: Record<string, "neutral" | "success" | "warning" | "danger" | "info"> = {
  pending_payment: "neutral",
  paid: "warning",
  approved: "info",
  printing: "info",
  ready: "info",
  delivered: "success",
  on_hold: "danger",
  cancelled: "neutral",
  refunded: "neutral",
};
const ART: Record<string, "neutral" | "success" | "warning" | "danger" | "info"> = {
  queued: "neutral",
  generating: "info",
  evaluating: "info",
  finalizing: "info",
  ready: "success",
  needs_review: "warning",
  failed: "danger",
};

export function OrderBadge({ status }: { status: string }) {
  return <Badge tone={ORDER[status] ?? "neutral"}>{status.replaceAll("_", " ")}</Badge>;
}
export function ArtworkBadge({ status }: { status: string }) {
  return <Badge tone={ART[status] ?? "neutral"}>{status.replaceAll("_", " ")}</Badge>;
}
