"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { FramedArtwork, FrameSwatches, frameMoulding, type FrameStyle } from "./framed-artwork";

/**
 * Where the print hangs in the living-room photo (public/rooms/living-room.webp,
 * a square image), in % of the photo: centred on the wall above the sideboard,
 * sized to an A3 print in a slim frame.
 */
const ROOM = { src: "/rooms/living-room.webp", top: 10, left: 41.5, width: 43.8, height: 62 };

function RoomMockup({ imageUrl, alt, frame, onOpen }: { imageUrl: string | null; alt: string; frame: FrameStyle; onOpen: () => void }) {
  const t = useTranslations("frame");
  const clip = `inset(${ROOM.top}% ${100 - ROOM.left - ROOM.width}% ${100 - ROOM.top - ROOM.height}% ${ROOM.left}%)`;
  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-[var(--radius-card)] bg-[#d9cdb9]">
      <img src={ROOM.src} alt={t("roomAlt")} className="absolute inset-0 h-full w-full object-cover" />
      <button
        type="button"
        onClick={onOpen}
        disabled={!imageUrl}
        aria-label={t("enlarge")}
        className="absolute cursor-zoom-in p-[0.95%] transition-[background,transform] duration-300 hover:scale-[1.015] focus-visible:outline-offset-4"
        style={{
          top: `${ROOM.top}%`,
          left: `${ROOM.left}%`,
          width: `${ROOM.width}%`,
          height: `${ROOM.height}%`,
          background: frameMoulding(frame),
          // Light comes from the window on the left: the shadow falls to the right.
          boxShadow: "14px 22px 34px -8px rgba(30,18,8,0.55), 4px 6px 10px rgba(30,18,8,0.35), inset 0 0 0 1px rgba(0,0,0,0.25)",
        }}
      >
        {imageUrl ? <img src={imageUrl} alt={alt} className="block h-full w-full object-cover" /> : <div className="h-full w-full bg-[#fbf8f2]" />}
      </button>
      {/* The window light and shadows of the wall fall across the print too. */}
      <img src={ROOM.src} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45 mix-blend-soft-light" style={{ clipPath: clip }} />
    </div>
  );
}

/** A print hanging in the living room, for display only (landing page). */
export function RoomScene({ imageUrl, alt, frame = "oak", className }: { imageUrl: string; alt: string; frame?: FrameStyle; className?: string }) {
  const t = useTranslations("frame");
  const clip = `inset(${ROOM.top}% ${100 - ROOM.left - ROOM.width}% ${100 - ROOM.top - ROOM.height}% ${ROOM.left}%)`;
  return (
    <div className={cn("relative aspect-square w-full overflow-hidden bg-[#d9cdb9]", className)}>
      <img src={ROOM.src} alt={t("roomAlt")} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      <div
        className="absolute p-[0.95%]"
        style={{
          top: `${ROOM.top}%`,
          left: `${ROOM.left}%`,
          width: `${ROOM.width}%`,
          height: `${ROOM.height}%`,
          background: frameMoulding(frame),
          boxShadow: "14px 22px 34px -8px rgba(30,18,8,0.55), 4px 6px 10px rgba(30,18,8,0.35), inset 0 0 0 1px rgba(0,0,0,0.25)",
        }}
      >
        <img src={imageUrl} alt={alt} loading="lazy" className="block h-full w-full object-cover" />
      </div>
      <img src={ROOM.src} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45 mix-blend-soft-light" style={{ clipPath: clip }} />
    </div>
  );
}

/** The finished artwork: on a living-room wall (default) or as a framed close-up, in the chosen frame colour. */
export function ArtworkShowcase({ imageUrl, alt, className }: { imageUrl: string | null; alt: string; className?: string }) {
  const t = useTranslations("frame");
  const [frame, setFrame] = useState<FrameStyle>("oak");
  const [mode, setMode] = useState<"room" | "close">("room");
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => dialog.current?.showModal();
  return (
    <figure className={cn("w-full", className)}>
      <div role="tablist" aria-label={t("viewLabel")} className="mb-3 inline-flex rounded-full bg-surface p-1 text-sm shadow-[0_0_0_1px_var(--color-line)]">
        {(["room", "close"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={cn("rounded-full px-4 py-1.5 font-semibold transition", mode === m ? "bg-ink text-paper" : "text-ink-soft hover:text-ink")}
          >
            {m === "room" ? t("viewRoom") : t("viewClose")}
          </button>
        ))}
      </div>
      {mode === "room" ? (
        <RoomMockup imageUrl={imageUrl} alt={alt} frame={frame} onOpen={open} />
      ) : (
        <button type="button" onClick={open} disabled={!imageUrl} aria-label={t("enlarge")} className="block w-full cursor-zoom-in">
          <FramedArtwork imageUrl={imageUrl} alt={alt} frame={frame} />
        </button>
      )}
      {/* Full-screen view; a click on the backdrop closes it. */}
      <dialog
        ref={dialog}
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        className="m-auto max-h-none max-w-none bg-transparent p-0 backdrop:bg-black/85 backdrop:backdrop-blur-sm"
      >
        <div className="relative">
          {imageUrl && <img src={imageUrl} alt={alt} className="block max-h-[92dvh] max-w-[94vw] rounded-sm object-contain shadow-2xl" />}
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label={t("close")}
            className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-black/60 text-xl text-white backdrop-blur hover:bg-black/80"
          >
            ×
          </button>
        </div>
      </dialog>
      <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <span>{t("caption")}</span>
        <FrameSwatches frame={frame} onChange={setFrame} />
      </figcaption>
    </figure>
  );
}
