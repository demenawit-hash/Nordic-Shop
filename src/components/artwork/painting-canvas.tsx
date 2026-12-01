"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * "Painting in progress" animation: a 3D grid of points rolling in slow waves
 * across the canvas area, lit in gold, with a glow sweeping through it.
 * Pure canvas 2D, sized to its parent; a single still frame with reduced motion.
 * `transparent` drops the backdrop and vignette so the wave floats over other content.
 */
export function PaintingCanvas({ className, transparent = false }: { className?: string; transparent?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let raf = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const COLS = 34;
    const ROWS = 52;
    const start = performance.now();

    const draw = (now: number) => {
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, w, h);
      if (!transparent) {
        const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
        bg.addColorStop(0, "#2a1d13");
        bg.addColorStop(1, "#0d0906");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      }

      // A sheet of points on the x/z plane, tilted towards the viewer and projected in perspective.
      const focal = 1.6;
      const tilt = 0.9;
      const cos = Math.cos(tilt);
      const sin = Math.sin(tilt);
      // The glow sweeps from the bottom of the canvas to the top, then starts again.
      const sweep = ((t * 0.22) % 1.4) - 0.2;

      for (let r = 0; r < ROWS; r++) {
        const v = r / (ROWS - 1);
        for (let c = 0; c < COLS; c++) {
          const u = c / (COLS - 1);
          const x = (u - 0.5) * 2.4;
          const z = (v - 0.5) * 3.6;
          const y =
            0.16 * Math.sin(x * 2.2 + t * 1.3) +
            0.12 * Math.sin(z * 1.7 - t * 1.05) +
            0.07 * Math.sin((x + z) * 3.1 + t * 1.9);
          // rotate around the x axis, then push away from the camera
          const yr = y * cos - z * sin;
          const zr = y * sin + z * cos + 3.4;
          const px = w / 2 + ((x * focal) / zr) * w * 0.95;
          const py = h / 2 + ((yr * focal) / zr) * h * 0.95 * 1.25;
          if (px < -4 || px > w + 4 || py < -4 || py > h + 4) continue;

          const depth = Math.min(1, Math.max(0, (6 - zr) / 4));
          const crest = (y + 0.35) / 0.7;
          const glow = Math.exp(-(((1 - py / h - sweep) / 0.12) ** 2));
          const a = Math.min(1, 0.12 + depth * 0.45 + crest * 0.25 + glow * 0.6);
          const size = (0.6 + depth * 1.5 + glow * 1.2) * Math.min(1.4, w / 260);
          ctx.fillStyle = glow > 0.35 ? `rgba(255, 236, 190, ${a})` : `rgba(214, 176, 106, ${a})`;
          ctx.beginPath();
          ctx.arc(px, py, size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Soft vignette so the grid melts into the frame.
      if (!transparent) {
        const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
        vig.addColorStop(0, "rgba(0,0,0,0)");
        vig.addColorStop(1, "rgba(0,0,0,0.65)");
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
      }

      if (!still) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [transparent]);

  return <canvas ref={ref} className={cn("block h-full w-full", className)} aria-hidden />;
}
