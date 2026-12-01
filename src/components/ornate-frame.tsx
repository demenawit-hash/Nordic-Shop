import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Museum-style gilded frame: carved outer moulding with corner ornaments,
 * a twisted rope bead, a gold lip and a linen liner around the picture.
 * Pure CSS/SVG, so it scales with its container.
 */

function Corner({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn("pointer-events-none absolute h-12 w-12 sm:h-16 sm:w-16", className)}>
      <defs>
        <linearGradient id="of-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fbe7b0" />
          <stop offset="45%" stopColor="#c99a45" />
          <stop offset="100%" stopColor="#7a5520" />
        </linearGradient>
      </defs>
      <g fill="url(#of-gold)" stroke="#5e3f14" strokeWidth="0.8" strokeLinejoin="round">
        {/* acanthus scrolls along both edges */}
        <path d="M6 6 C20 4 34 6 46 14 C38 12 30 13 24 18 C30 18 34 22 33 27 C28 22 20 20 14 24 C12 18 9 12 6 6 Z" />
        <path d="M6 6 C4 20 6 34 14 46 C12 38 13 30 18 24 C18 30 22 34 27 33 C22 28 20 20 24 14 C18 12 12 9 6 6 Z" />
        {/* central shell */}
        <path d="M8 8 C16 10 22 16 24 24 C16 22 10 16 8 8 Z" />
      </g>
      <circle cx="24" cy="24" r="3.4" fill="#b23a3a" stroke="#5e3f14" strokeWidth="0.8" />
      <circle cx="23" cy="23" r="1" fill="#ffd9d0" opacity="0.8" />
    </svg>
  );
}

export function OrnateFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("ornate-frame relative", className)}>
      <div className="ornate-frame__rope">
        <div className="ornate-frame__lip">
          <div className="ornate-frame__liner">
            <div className="ornate-frame__fillet">{children}</div>
          </div>
        </div>
      </div>
      <Corner className="-left-1 -top-1" />
      <Corner className="-right-1 -top-1 -scale-x-100" />
      <Corner className="-bottom-1 -left-1 -scale-y-100" />
      <Corner className="-bottom-1 -right-1 -scale-100" />
    </div>
  );
}
