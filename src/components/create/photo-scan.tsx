"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const STEPS = ["upload", "detect", "face", "sharp", "light", "ready"] as const;

/**
 * Shown while the photo uploads and is checked: the photo under a sweeping
 * scan beam with focus brackets, and a checklist that ticks off as the
 * studio "studies" it. Uploading is the real first step; the checks then
 * advance on a timer and the last one waits for the server's answer.
 */
export function PhotoScan({ previewUrl, phase, alt }: { previewUrl: string | null; phase: "uploading" | "validating"; alt: string }) {
  const t = useTranslations("create.scan");
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (phase === "uploading") {
      setStep(0);
      return;
    }
    setStep(1);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 850);
    return () => clearInterval(timer);
  }, [phase]);

  const progress = ((step + 0.5) / STEPS.length) * 100;

  return (
    <div className="mt-5 rounded-[var(--radius-card)] border border-gold/40 bg-surface/60 p-5 sm:p-6" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
        <div className="relative size-44 shrink-0 overflow-hidden rounded-2xl bg-paper-deep shadow-[0_18px_40px_-18px_rgba(0,0,0,0.7)] ring-1 ring-gold/50">
          {previewUrl && <img src={previewUrl} alt={alt} className="h-full w-full object-cover" />}
          {/* scan beam */}
          <div className="absolute inset-x-0 h-16 animate-[scan_1.8s_ease-in-out_infinite_alternate] bg-gradient-to-b from-transparent via-[#f3dc9e]/45 to-transparent mix-blend-screen" />
          <div className="absolute inset-0 bg-[linear-gradient(transparent_95%,rgba(243,220,158,0.18)_95%),linear-gradient(90deg,transparent_95%,rgba(243,220,158,0.18)_95%)] bg-[length:14px_14px]" />
          {/* focus brackets close in once the pet is "found" */}
          <div className={cn("absolute transition-all duration-700", step >= 2 ? "inset-[22%]" : "inset-[8%]")}>
            {["left-0 top-0 border-l-2 border-t-2", "right-0 top-0 border-r-2 border-t-2", "bottom-0 left-0 border-b-2 border-l-2", "bottom-0 right-0 border-b-2 border-r-2"].map((c) => (
              <span key={c} className={cn("absolute size-5 border-[#f3dc9e]", c)} />
            ))}
          </div>
        </div>

        <div className="w-full min-w-0">
          <p className="font-serif text-xl text-ink">{t("title")}</p>
          <ul className="mt-3 space-y-2 text-sm">
            {STEPS.map((s, i) => (
              <li key={s} className={cn("flex items-center gap-3 transition-opacity duration-500", i > step ? "opacity-35" : "opacity-100")}>
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full text-[11px] transition-colors",
                    i < step ? "bg-gold text-on-accent" : i === step ? "border-2 border-gold" : "border border-line",
                  )}
                  aria-hidden
                >
                  {i < step ? "✓" : i === step ? <span className="size-1.5 animate-ping rounded-full bg-gold" /> : ""}
                </span>
                <span className={cn(i === step ? "font-medium text-ink" : "text-ink-soft")}>{t(s)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 h-1 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-gradient-to-r from-gold to-gold-ink transition-all duration-700" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
