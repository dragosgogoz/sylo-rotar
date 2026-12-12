"use client";

// The simulated crowd, painted on a canvas over the ground of the site map.

import { useEffect, useRef } from "react";
import type { Point } from "@/lib/shapes";

/** Fixed offsets inside a circle of radius 1, made once, for spreading the drawn dots around a real one. */
export const SPREAD: [number, number][] = (() => {
  const list: [number, number][] = [];
  let seed = 12345;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 4093; i++) {
    const angle = next() * Math.PI * 2;
    const far = Math.sqrt(next());
    list.push([Math.cos(angle) * far, Math.sin(angle) * far]);
  }
  return list;
})();

/**
 * The crowd painted on a canvas: for very many dots (about 100,000), which an
 * SVG path cannot redraw every second. Ten times a second each dot is drawn a
 * little further between its last two positions, so the crowd flows.
 */
export function CrowdCanvas({ dots, per, box, colour }: { dots: Point[]; per: number; box: { x: number; y: number; w: number; h: number }; colour: string }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const from = useRef<Point[]>([]);
  const to = useRef<Point[]>([]);
  const since = useRef(0);

  useEffect(() => {
    // Start each move from where the dots are drawn now.
    from.current = to.current.length === dots.length ? to.current : dots;
    to.current = dots;
    since.current = performance.now();
  }, [dots]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const WIDTH = 1500;
    el.width = WIDTH;
    el.height = Math.round((WIDTH * box.h) / box.w);
    const scale = WIDTH / box.w;
    const reach = 34 * scale;
    const paint = () => {
      const a = from.current;
      const b = to.current;
      const t = Math.min(1, (performance.now() - since.current) / 1000);
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.fillStyle = colour;
      // Each dot is faint, so the picture reads like real density: calm ground is a light sprinkle,
      // and only where people stand shoulder to shoulder do the dots pile up into a dark mass.
      ctx.globalAlpha = 0.42;
      for (let i = 0; i < b.length; i++) {
        const x = ((a[i].x + (b[i].x - a[i].x) * t) - box.x) * scale;
        const y = ((a[i].y + (b[i].y - a[i].y) * t) - box.y) * scale;
        ctx.fillRect(x, y, 1.4, 1.4);
        for (let j = 1; j < per; j++) {
          const o = SPREAD[(i * 131 + j * 17) % SPREAD.length];
          ctx.fillRect(x + o[0] * reach, y + o[1] * reach, 1.4, 1.4);
        }
      }
    };
    paint();
    const timer = setInterval(paint, 100);
    return () => clearInterval(timer);
  }, [per, box.x, box.y, box.w, box.h, colour]);

  return <canvas ref={canvas} style={{ width: "100%", height: "100%", display: "block" }} />;
}
