"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PaintingCanvas } from "./painting-canvas";

/**
 * "Painting in progress" stage: the pet's photo and the chosen character's sample
 * portrait shuffle like two cards being blended into one, under a translucent
 * gold wave. Falls back to the plain wave when neither image is available.
 */

function Card({ src, label, className }: { src: string; label: string; className?: string }) {
  return (
    <figure className={cn("shuffle-card", className)}>
      <img src={src} alt="" className="aspect-[4/5] w-full rounded-[10px] object-cover" draggable={false} />
      <figcaption className="mt-2 truncate text-center font-serif text-[13px] italic text-[#3b2a1a]">{label}</figcaption>
    </figure>
  );
}

export function PaintingStage({
  petPhotoUrl,
  petLabel,
  characterImage,
  characterLabel,
  children,
}: {
  petPhotoUrl: string | null;
  petLabel: string;
  characterImage: string | null;
  characterLabel: string;
  /** Overlays: tips, progress bar. */
  children?: ReactNode;
}) {
  // The polled view re-signs the photo URL every few seconds; keep the first one so the card doesn't reload.
  const [pet] = useState(petPhotoUrl);
  const cards = [pet && { src: pet, label: petLabel }, characterImage && { src: characterImage, label: characterLabel }].filter(
    (c): c is { src: string; label: string } => !!c,
  );

  return (
    <div className="painting-stage relative aspect-[2/3] overflow-hidden rounded-[22px]">
      {cards.length === 0 ? (
        <PaintingCanvas className="absolute inset-0" />
      ) : (
        <>
          <div aria-hidden className="painting-stage__halo absolute inset-0" />
          <div aria-hidden className="absolute inset-0 isolate">
            {cards.length === 2 ? (
              <>
                <Card src={cards[0]!.src} label={cards[0]!.label} className="shuffle-card--a" />
                <Card src={cards[1]!.src} label={cards[1]!.label} className="shuffle-card--b" />
              </>
            ) : (
              <Card src={cards[0]!.src} label={cards[0]!.label} className="shuffle-card--solo" />
            )}
          </div>
          <PaintingCanvas transparent className="painting-stage__wave pointer-events-none absolute inset-0" />
          <div aria-hidden className="painting-stage__sheen pointer-events-none absolute inset-0" />
        </>
      )}
      {children}
    </div>
  );
}
