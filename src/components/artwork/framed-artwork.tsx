"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export const FRAME_STYLES = {
  oak: { label: "Oak", light: "#caa57a", dark: "#8c6640" },
  black: { label: "Black", light: "#3a3532", dark: "#141110" },
  white: { label: "White", light: "#fbfaf7", dark: "#d9d4cb" },
} as const;
export type FrameStyle = keyof typeof FRAME_STYLES;

export function frameMoulding(frame: FrameStyle) {
  const { light, dark } = FRAME_STYLES[frame];
  return `linear-gradient(135deg, ${light} 0%, ${dark} 55%, ${light} 100%)`;
}

/**
 * The finished artwork, large, in a moulded frame with a bevelled mount.
 * The frame colour is a presentation choice only (frames aren't sold).
 */
export function FramedArtwork({ imageUrl, alt, frame, className }: { imageUrl: string | null; alt: string; frame: FrameStyle; className?: string }) {
  return (
    <div
      className={cn("p-[4.5%] transition-[background] duration-300", className)}
      style={{
        background: frameMoulding(frame),
        boxShadow: [
          "0 28px 50px -22px rgba(40,25,10,0.55)",
          "0 8px 18px -8px rgba(40,25,10,0.35)",
          "inset 0 2px 1px rgba(255,255,255,0.45)",
          "inset 0 -3px 3px rgba(0,0,0,0.35)",
          "inset 2px 0 1px rgba(255,255,255,0.25)",
          "inset -2px 0 2px rgba(0,0,0,0.3)",
        ].join(", "),
      }}
    >
      {/* Mount with a bevelled opening */}
      <div className="bg-[#fbf8f2] p-[7%] shadow-[inset_0_3px_8px_rgba(0,0,0,0.28)]">
        <div className="shadow-[0_0_0_1px_rgba(0,0,0,0.12),inset_0_0_0_1px_rgba(255,255,255,0.6)]">
          {imageUrl ? <img src={imageUrl} alt={alt} className="block w-full bg-paper" /> : <div className="aspect-[297/420] bg-paper" />}
        </div>
      </div>
    </div>
  );
}

export function FrameSwatches({ frame, onChange }: { frame: FrameStyle; onChange: (f: FrameStyle) => void }) {
  const t = useTranslations("frame");
  return (
    <span className="flex items-center gap-1.5" role="radiogroup" aria-label={t("colourLabel")}>
      {(Object.keys(FRAME_STYLES) as FrameStyle[]).map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={frame === k}
          aria-label={t("colourOption", { colour: t(`colours.${k}`) })}
          onClick={() => onChange(k)}
          className={cn("size-6 rounded-full border-2 transition", frame === k ? "border-ink" : "border-line")}
          style={{ background: `linear-gradient(135deg, ${FRAME_STYLES[k].light}, ${FRAME_STYLES[k].dark})` }}
        />
      ))}
    </span>
  );
}
