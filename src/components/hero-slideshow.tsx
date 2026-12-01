"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Hero portrait card: the sample portraits crossfade under a slow Ken Burns
 * zoom on a tilted card stack, with floating info cards around it.
 * Pauses on hover/focus and when the tab is hidden.
 */

/** `dotLabel` is the accessible name of the slide's progress button. */
export type Slide = { src: string; title: string; tagline: string; dotLabel: string };

const INTERVAL_MS = 5000;

/** Floating cards around the portrait (already translated). */
export type HeroBadges = { preview: string; seal: string };

export function HeroSlideshow({ slides, label, badges, className }: { slides: Slide[]; label: string; badges: HeroBadges; className?: string }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;

  const next = useCallback(() => setActive((i) => (i + 1) % count), [count]);

  useEffect(() => {
    if (paused || count < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      if (!document.hidden) next();
    }, INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [paused, count, next, active]);

  const current = slides[active];
  return (
    <figure
      className={cn("group relative", className)}
      aria-roledescription="carousel"
      aria-label={label}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="relative mx-auto w-[86%] sm:w-[80%]">
        {/* The stack behind the card */}
        <div aria-hidden className="absolute inset-0 translate-x-3 translate-y-3 rotate-[5deg] rounded-[2rem] bg-blush shadow-[var(--shadow-card)]" />
        <div aria-hidden className="absolute inset-0 translate-x-1.5 translate-y-1.5 rotate-[2.5deg] rounded-[2rem] bg-surface/80 ring-1 ring-line" />

        <div className="relative rotate-[-1.5deg] rounded-[2rem] bg-surface p-3 shadow-[var(--shadow-frame)] ring-1 ring-line transition-transform duration-500 group-hover:rotate-0">
          <div className="relative aspect-[4/5] overflow-hidden rounded-[1.4rem] bg-paper-deep">
            {slides.map((s, i) => (
              <img
                key={s.src}
                src={s.src}
                alt={s.title}
                width={960}
                height={1200}
                loading={i === 0 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : "auto"}
                aria-hidden={i !== active}
                className={cn("hero-frame__slide absolute inset-0 h-full w-full object-cover", i === active && "is-active")}
              />
            ))}
          </div>
        </div>

        {/* "Preview in about a minute" tab */}
        <span className="absolute -left-4 -top-4 z-10 -rotate-6 rounded-full bg-blush px-4 py-2 text-sm font-semibold text-ink shadow-[0_8px_20px_-12px_rgba(80,30,15,0.6)] ring-1 ring-line sm:-left-8">
          {badges.preview}
        </span>
        {/* Rotating seal */}
        <span aria-hidden className="absolute -right-6 -top-8 z-10 hidden size-28 sm:block">
          <svg viewBox="0 0 100 100" className="size-full animate-[spin_22s_linear_infinite] drop-shadow-[0_8px_14px_rgba(80,30,15,0.25)]">
            <defs>
              <path id="seal-circle" d="M50,50 m-36,0 a36,36 0 1,1 72,0 a36,36 0 1,1 -72,0" />
            </defs>
            <circle cx="50" cy="50" r="49" fill="var(--color-surface)" stroke="var(--color-line)" />
            <text fill="var(--color-highlight)" fontSize="9.6" fontWeight="700" letterSpacing="2.2">
              <textPath href="#seal-circle">{badges.seal}</textPath>
            </text>
          </svg>
          <span className="absolute inset-0 grid place-items-center text-2xl text-accent">✦</span>
        </span>
        {/* Name tag for the current character */}
        <figcaption className="float-card absolute -bottom-6 -left-3 z-10 max-w-[78%] px-4 py-3 sm:-left-10" aria-live="polite">
          <p className="font-serif text-lg font-semibold leading-tight">{current?.title}</p>
          <p className="truncate text-xs text-muted">{current?.tagline}</p>
        </figcaption>
      </div>

      {/* Progress */}
      <div className="mt-10 flex items-center justify-center gap-2 sm:mt-12">
        {slides.map((s, i) => (
          <button
            key={s.src}
            type="button"
            onClick={() => setActive(i)}
            aria-label={s.dotLabel}
            aria-current={i === active}
            className="hero-frame__dot relative h-1.5 overflow-hidden rounded-full bg-line"
            data-active={i === active}
          >
            {i === active && (
              <span
                key={`${active}-${paused}`}
                className="hero-frame__progress absolute inset-y-0 left-0 rounded-full bg-accent"
                style={{ animationDuration: `${INTERVAL_MS}ms`, animationPlayState: paused ? "paused" : "running" }}
              />
            )}
          </button>
        ))}
      </div>
    </figure>
  );
}
