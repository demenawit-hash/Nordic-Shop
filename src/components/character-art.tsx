"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Illustrated sample portrait for a character card: a pet in that
 * character's costume and setting. Used until a real sample portrait is set
 * (characters.card_image or src/config/character-samples.ts).
 */

type Look = {
  pet: "dog" | "cat";
  fur: string;
  furLight: string;
  garment: string;
  garmentDeep: string;
  trim: string;
  scene: "castle" | "palace" | "fjord" | "studio" | "maps" | "hall";
};

const GOLD = "#d9b86a";

const LOOKS: Record<string, Look> = {
  "medieval-lady": { pet: "cat", fur: "#9a8f86", furLight: "#e9e2da", garment: "#6b2335", garmentDeep: "#3f1320", trim: GOLD, scene: "castle" },
  "renaissance-lady": { pet: "dog", fur: "#c79a63", furLight: "#f1dcbc", garment: "#2f5a46", garmentDeep: "#1a3428", trim: GOLD, scene: "studio" },
  "royal-queen": { pet: "cat", fur: "#d99a55", furLight: "#f6e1c4", garment: "#2c3f7a", garmentDeep: "#18234a", trim: GOLD, scene: "palace" },
  "medieval-lord": { pet: "dog", fur: "#6b4a32", furLight: "#c9a585", garment: "#2f4a2c", garmentDeep: "#1b2c19", trim: "#b8bcc2", scene: "hall" },
  "viking-warrior": { pet: "dog", fur: "#bfa27e", furLight: "#efe3d0", garment: "#5a4632", garmentDeep: "#33281c", trim: "#b07a3a", scene: "fjord" },
  "renaissance-nobleman": { pet: "cat", fur: "#3b3433", furLight: "#d6cfc8", garment: "#1d1a18", garmentDeep: "#0d0b0a", trim: GOLD, scene: "studio" },
  "royal-king": { pet: "dog", fur: "#d9b07a", furLight: "#f7e9d3", garment: "#8a1c2b", garmentDeep: "#55101a", trim: GOLD, scene: "palace" },
  general: { pet: "dog", fur: "#d9b07a", furLight: "#f7e9d3", garment: "#1f2a44", garmentDeep: "#121a2c", trim: GOLD, scene: "studio" },
  explorer: { pet: "dog", fur: "#8a5a34", furLight: "#e2c09a", garment: "#8a7550", garmentDeep: "#5a4b32", trim: "#5a3a22", scene: "maps" },
  // The "before" photo on the landing page: the same dog as the Royal King sample, no costume.
  _photo: { pet: "dog", fur: "#d9b07a", furLight: "#f7e9d3", garment: "#d9b07a", garmentDeep: "#b98f5c", trim: GOLD, scene: "studio" },
};

const FALLBACK: Look = { pet: "dog", fur: "#b8885a", furLight: "#efd9bb", garment: "#5c4b3c", garmentDeep: "#2b2118", trim: GOLD, scene: "studio" };

function Scene({ scene, accent }: { scene: Look["scene"]; accent: string }) {
  switch (scene) {
    case "castle":
      return (
        <g opacity="0.55">
          <path d="M66 14 h20 v34 h-20 Z M66 14 q10 -10 20 0" fill="#f3d9a4" opacity="0.35" />
          <path d="M76 4 v44 M66 30 h20" stroke="#2a1a12" strokeWidth="1.2" />
          <rect x="4" y="18" width="18" height="40" fill={accent} opacity="0.5" />
          <path d="M4 22 h18 M4 30 h18 M4 38 h18 M4 46 h18" stroke={GOLD} strokeWidth="0.5" opacity="0.6" />
        </g>
      );
    case "palace":
      return (
        <g opacity="0.5">
          <rect x="6" y="0" width="8" height="125" fill="#f2e6cf" opacity="0.25" />
          <rect x="86" y="0" width="8" height="125" fill="#f2e6cf" opacity="0.25" />
          <path d="M0 0 Q20 30 8 125 L0 125 Z" fill={accent} opacity="0.8" />
          <path d="M100 0 Q80 30 92 125 L100 125 Z" fill={accent} opacity="0.8" />
        </g>
      );
    case "fjord":
      return (
        <g>
          <path d="M0 70 L18 44 L30 58 L46 34 L62 56 L76 40 L100 66 V125 H0 Z" fill="#4c5b66" opacity="0.7" />
          <path d="M0 80 L22 62 L40 74 L60 60 L82 72 L100 64 V125 H0 Z" fill="#2c3a44" opacity="0.8" />
          <rect x="0" y="0" width="100" height="40" fill="#dfe6ea" opacity="0.12" />
        </g>
      );
    case "maps":
      return (
        <g opacity="0.4" fill="none" stroke="#f0dcb4" strokeWidth="0.5">
          <circle cx="82" cy="24" r="13" />
          <path d="M69 24 h26 M82 11 v26 M72 16 q10 8 20 0 M72 32 q10 -8 20 0" />
          <path d="M4 10 q10 6 4 14 t6 16 M14 6 q-4 10 6 12" />
          <path d="M2 40 h24 M2 46 h18" strokeDasharray="1.5 1.5" />
        </g>
      );
    case "hall":
      return (
        <g opacity="0.5">
          <path d="M70 6 h14 l-7 18 Z" fill={accent} />
          <path d="M77 6 v18" stroke={GOLD} strokeWidth="0.6" />
          <circle cx="14" cy="26" r="7" fill="#f7c66b" opacity="0.35" />
          <rect x="12.5" y="30" width="3" height="16" fill="#3a2a1c" />
        </g>
      );
    default:
      return <ellipse cx="50" cy="48" rx="40" ry="34" fill="#f3d9a4" opacity="0.08" />;
  }
}

function Garment({ slug, look }: { slug: string; look: Look }) {
  const { garment, garmentDeep, trim } = look;
  const body = <path d="M8 125 C10 100 24 90 38 87 L62 87 C76 90 90 100 92 125 Z" fill={garment} />;
  const shade = (
    <path d="M8 125 C10 104 20 96 30 92 C26 104 26 116 28 125 Z M92 125 C90 104 80 96 70 92 C74 104 74 116 72 125 Z" fill={garmentDeep} opacity="0.7" />
  );
  switch (slug) {
    case "medieval-lady":
      return (
        <g>
          {body}
          {shade}
          <path d="M36 88 Q50 104 64 88" fill="none" stroke={trim} strokeWidth="1.6" />
          {[38, 42, 46, 50, 54, 58, 62].map((x, i) => (
            <circle key={x} cx={x} cy={89 + Math.sin((i / 6) * Math.PI) * 8} r="1.1" fill="#f4efe6" />
          ))}
        </g>
      );
    case "renaissance-lady":
      return (
        <g>
          {body}
          {shade}
          <path d="M22 98 q6 -4 10 0 q-2 8 -10 10 Z M78 98 q-6 -4 -10 0 q2 8 10 10 Z" fill={trim} opacity="0.7" />
          <path d="M37 87 q4 4 8 0 q4 4 8 0 q4 4 8 0 q4 4 2 2" fill="#f4efe6" stroke="#e4dccd" strokeWidth="0.8" />
          <path d="M50 92 v8" stroke={trim} strokeWidth="0.8" />
          <circle cx="50" cy="102" r="2.2" fill="#a8182c" stroke={trim} strokeWidth="0.8" />
        </g>
      );
    case "royal-queen":
    case "royal-king":
      return (
        <g>
          <path d="M4 125 C6 98 22 86 36 85 L64 85 C78 86 94 98 96 125 Z" fill={garment} />
          {shade}
          <path d="M30 88 C34 100 36 112 35 125 L45 125 C44 110 44 98 42 88 Z M70 88 C66 100 64 112 65 125 L55 125 C56 110 56 98 58 88 Z" fill="#f7f3ea" />
          {[
            [38, 98],
            [37, 110],
            [62, 98],
            [63, 110],
            [39, 120],
            [61, 120],
          ].map(([x, y]) => (
            <path key={`${x}-${y}`} d={`M${x} ${y} l0.8 2.4 l-1.6 0 Z`} fill="#1a1412" />
          ))}
          <path d="M40 90 Q50 100 60 90" fill="none" stroke={trim} strokeWidth="1.8" strokeDasharray="2.2 1" />
        </g>
      );
    case "medieval-lord":
      return (
        <g>
          {body}
          {shade}
          <path d="M8 125 C10 104 18 94 28 90 L32 125 Z" fill="#4a3424" />
          <ellipse cx="72" cy="94" rx="12" ry="7" fill={trim} />
          <path d="M62 94 q10 -4 20 0 M63 98 q9 -4 18 0" stroke="#7d8288" strokeWidth="0.8" fill="none" />
          <circle cx="42" cy="93" r="3" fill={GOLD} stroke="#7a5a20" strokeWidth="0.8" />
        </g>
      );
    case "viking-warrior":
      return (
        <g>
          {body}
          <path d="M6 125 C8 100 18 88 34 84 Q50 92 66 84 C82 88 92 100 94 125 Z" fill="#6e5a44" />
          {Array.from({ length: 18 }, (_, i) => {
            const x = 10 + i * 4.6;
            const y = 92 + Math.abs(9 - i) * 1.2;
            return <path key={i} d={`M${x} ${y} l1.5 7 l1.5 -7`} stroke="#3f3224" strokeWidth="0.7" fill="none" opacity="0.8" />;
          })}
          <circle cx="50" cy="94" r="4" fill={trim} stroke="#6a4520" strokeWidth="1" />
          <path d="M47 94 h6 M50 91 v6" stroke="#6a4520" strokeWidth="0.8" />
        </g>
      );
    case "renaissance-nobleman":
      return (
        <g>
          {body}
          {shade}
          <path d="M40 104 v21 M60 104 v21 M50 104 v21" stroke={trim} strokeWidth="0.6" opacity="0.6" />
          <ellipse cx="50" cy="88" rx="17" ry="5.5" fill="#f4efe6" />
          <path d="M34 88 q2 -4 4 0 q2 -4 4 0 q2 -4 4 0 q2 -4 4 0 q2 -4 4 0 q2 -4 4 0 q2 -4 4 0 q2 -4 4 0" fill="none" stroke="#d8d0c0" strokeWidth="0.7" />
          <path d="M30 96 Q50 118 70 96" fill="none" stroke={trim} strokeWidth="1.6" strokeDasharray="2.6 1.2" />
        </g>
      );
    case "explorer":
      return (
        <g>
          {body}
          {shade}
          <path d="M30 90 L62 125 L68 125 L36 89 Z" fill="#5a3a22" />
          <path d="M38 87 L50 98 L62 87 L58 86 L50 93 L42 86 Z" fill="#8f2a24" />
          <path d="M64 100 l6 0 M64 104 l6 0" stroke="#3b2a1a" strokeWidth="1" />
          <circle cx="73" cy="112" r="4" fill="#c9a24a" stroke="#6d5320" strokeWidth="0.8" />
          <path d="M73 109 l1 3 l-1 3 l-1 -3 Z" fill="#7a1c1c" />
        </g>
      );
    default:
      return (
        <g>
          {body}
          {shade}
        </g>
      );
  }
}

function Pet({ look }: { look: Look }) {
  const { fur, furLight, pet } = look;
  return (
    <g>
      <path d="M40 76 L38 90 L62 90 L60 76 Z" fill={fur} />
      {pet === "dog" ? (
        <>
          <path d="M33 48 C24 50 21 66 26 78 C29 82 34 78 35 72 Z" fill={fur} />
          <path d="M67 48 C76 50 79 66 74 78 C71 82 66 78 65 72 Z" fill={fur} />
          <ellipse cx="50" cy="60" rx="17" ry="18.5" fill={fur} />
          <ellipse cx="50" cy="71" rx="9.5" ry="7.5" fill={furLight} />
          <path d="M50 44 C47 52 47 60 50 64 C53 60 53 52 50 44 Z" fill={furLight} opacity="0.6" />
          <ellipse cx="50" cy="66.5" rx="3.4" ry="2.4" fill="#1d1512" />
          <path d="M50 69 v3 M47 74 q3 2 6 0" stroke="#1d1512" strokeWidth="0.8" fill="none" />
        </>
      ) : (
        <>
          <path d="M34 52 L33 34 L45 45 Z" fill={fur} />
          <path d="M66 52 L67 34 L55 45 Z" fill={fur} />
          <path d="M35.5 48 L35 38.5 L42 45 Z M64.5 48 L65 38.5 L58 45 Z" fill="#e7b7a8" opacity="0.7" />
          <ellipse cx="50" cy="61" rx="17.5" ry="16" fill={fur} />
          <ellipse cx="50" cy="69" rx="8" ry="6" fill={furLight} />
          <path d="M48 66 h4 l-2 2.4 Z" fill="#d48a8a" />
          <path d="M50 68.5 v2 M47 72 q3 1.6 6 0" stroke="#1d1512" strokeWidth="0.7" fill="none" />
          <path d="M40 69 h-9 M40 71 h-8 M60 69 h9 M60 71 h8" stroke={furLight} strokeWidth="0.4" />
        </>
      )}
      {[43, 57].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="58" rx="2.4" ry={pet === "cat" ? 2.6 : 2.2} fill={pet === "cat" ? "#7d9a3e" : "#2b1a10"} />
          {pet === "cat" && <ellipse cx={x} cy="58" rx="0.8" ry="2.2" fill="#14100c" />}
          <circle cx={x + 0.8} cy="57.2" r="0.6" fill="#fff" opacity="0.85" />
        </g>
      ))}
    </g>
  );
}

function Headwear({ slug, look }: { slug: string; look: Look }) {
  const top = look.pet === "cat" ? 46 : 43;
  switch (slug) {
    case "medieval-lady":
      return (
        <g>
          <path d={`M35 ${top + 4} Q50 ${top - 2} 65 ${top + 4}`} fill="none" stroke={GOLD} strokeWidth="1.4" />
          <circle cx="50" cy={top + 1} r="1.8" fill="#9b1b30" stroke={GOLD} strokeWidth="0.6" />
        </g>
      );
    case "royal-queen":
      return (
        <g fill={GOLD} stroke="#8a6a2a" strokeWidth="0.5">
          <path d={`M39 ${top + 2} L41 ${top - 5} L44.5 ${top} L50 ${top - 9} L55.5 ${top} L59 ${top - 5} L61 ${top + 2} Z`} />
          <circle cx="50" cy={top - 4} r="1.3" fill="#9fd0ff" />
        </g>
      );
    case "royal-king":
      return (
        <g stroke="#7a5a20" strokeWidth="0.6">
          <path d={`M35 ${top + 3} L35 ${top - 9} L41 ${top - 3} L50 ${top - 13} L59 ${top - 3} L65 ${top - 9} L65 ${top + 3} Z`} fill={GOLD} />
          <rect x="35" y={top + 0.5} width="30" height="3.5" fill="#b8913f" />
          <circle cx="50" cy={top - 4} r="1.8" fill="#a8182c" />
          <circle cx="42" cy={top + 2} r="1" fill="#2a6ab8" />
          <circle cx="58" cy={top + 2} r="1" fill="#2a6ab8" />
        </g>
      );
    case "renaissance-nobleman":
      return <path d={`M33 ${top + 3} Q36 ${top - 9} 52 ${top - 8} Q68 ${top - 7} 68 ${top + 1} Q52 ${top - 2} 33 ${top + 3} Z`} fill="#1a1716" />;
    default:
      return null;
  }
}

type ArtProps = { slug: string; accent: string; image?: string | null; name: string; className?: string };

export function CharacterArt(props: ArtProps) {
  const t = useTranslations("characters");
  if (props.image)
    return <img src={props.image} alt={t("exampleAlt", { name: props.name })} className={cn("h-full w-full object-cover", props.className)} loading="lazy" />;
  return <IllustratedArt {...props} />;
}

function IllustratedArt({ slug, accent, name, className }: ArtProps) {
  const t = useTranslations("characters");
  const look = LOOKS[slug] ?? FALLBACK;
  // Unique per instance: the same card can appear in several (possibly hidden) SVGs on one page.
  const id = `ca-${slug}-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg
      viewBox="0 0 100 125"
      role="img"
      aria-label={t("exampleAlt", { name })}
      className={cn("h-full w-full", className)}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <radialGradient id={`${id}-bg`} cx="50%" cy="38%" r="80%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.9" />
          <stop offset="100%" stopColor="#140d08" />
        </radialGradient>
        <radialGradient id={`${id}-light`} cx="38%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#fff3d6" stopOpacity="0.22" />
          <stop offset="60%" stopColor="#fff3d6" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.35" />
        </radialGradient>
      </defs>
      <rect width="100" height="125" fill={`url(#${id}-bg)`} />
      <Scene scene={look.scene} accent={accent} />
      <Garment slug={slug} look={look} />
      <Pet look={look} />
      <Headwear slug={slug} look={look} />
      <rect width="100" height="125" fill={`url(#${id}-light)`} />
    </svg>
  );
}
