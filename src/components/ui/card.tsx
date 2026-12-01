import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-[var(--radius-card)] bg-surface p-5 shadow-[var(--shadow-card)] ring-1 ring-line/70 sm:p-7", className)} {...props} />;
}

export function Badge({ className, tone = "neutral", ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: "neutral" | "success" | "warning" | "danger" | "info" }) {
  const tones = {
    neutral: "bg-blush text-ink-soft",
    success: "bg-success/10 text-success",
    warning: "bg-gold/15 text-gold-ink",
    danger: "bg-danger/10 text-danger",
    info: "bg-info/10 text-info",
  };
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", tones[tone], className)} {...props} />;
}

export function Alert({ className, tone = "info", ...props }: React.HTMLAttributes<HTMLDivElement> & { tone?: "info" | "danger" | "success" }) {
  const tones = { info: "bg-blush/60 border-line text-ink-soft", danger: "bg-danger/5 border-danger/30 text-danger", success: "bg-success/5 border-success/30 text-success" };
  return <div role={tone === "danger" ? "alert" : "status"} className={cn("rounded-2xl border px-4 py-3 text-sm", tones[tone], className)} {...props} />;
}
