"use client";

// The simulated crowd, drawn over the ground of the site map.
//
// The backend sends how many people stand on each 10 m square. From far away
// that is drawn as heat, calm to packed, with one small label on each crowded
// patch saying about how many people are in it. Zoomed in, the heat fades and
// the people themselves appear: as many dots as the square holds, each at a
// spot that is always the same for that dot, so nothing flickers.

import { useEffect, useMemo, useRef } from "react";
import { unpackPeople } from "@/lib/pack";
import type { CrowdState, Point } from "@/lib/shapes";

type Box = { x: number; y: number; w: number; h: number };
type Theme = "light" | "dark";

/** Screen pixels per metre at which the people start to show, and at which the heat has made way for them. */
const PEOPLE_FROM = 1.6;
const PEOPLE_FULL = 3;
/** A patch gets a label when its squares hold more than this many people per square metre... */
const CROWDED = 2;
/** ...and it has at least this many squares and people. */
const PATCH_SQUARES = 4;
const PATCH_PEOPLE = 1500;
/** No more dots than this in one picture; past it every square shows the same share of its people. */
const MOST_DOTS = 140_000;

/** The legend's colours, calm to packed, with the people per square metre at which each is reached. */
const RAMP: { [T in Theme]: { at: number; rgb: [number, number, number]; alpha: number }[] } = {
  dark: [
    { at: 0.08, rgb: [34, 64, 46], alpha: 0 },
    { at: 0.3, rgb: [44, 96, 62], alpha: 0.7 },
    { at: 0.75, rgb: [138, 122, 42], alpha: 0.8 },
    { at: 1.5, rgb: [176, 100, 42], alpha: 0.85 },
    { at: 3, rgb: [201, 72, 31], alpha: 0.9 },
    { at: 4.6, rgb: [224, 36, 36], alpha: 0.95 },
  ],
  light: [
    { at: 0.08, rgb: [207, 232, 201], alpha: 0 },
    { at: 0.3, rgb: [207, 232, 201], alpha: 0.8 },
    { at: 0.75, rgb: [253, 226, 114], alpha: 0.85 },
    { at: 1.5, rgb: [253, 169, 79], alpha: 0.9 },
    { at: 3, rgb: [244, 98, 42], alpha: 0.9 },
    { at: 4.6, rgb: [200, 30, 30], alpha: 0.95 },
  ],
};
/** The colour of a person, by how crowded it is around them: pale where it is calm, towards red where it is packed. */
const DOT_STOPS: { [T in Theme]: { at: number; rgb: [number, number, number] }[] } = {
  dark: [
    { at: 0.5, rgb: [226, 232, 242] },
    { at: 1.5, rgb: [240, 222, 150] },
    { at: 3, rgb: [246, 172, 110] },
    { at: 4.8, rgb: [247, 118, 100] },
  ],
  light: [
    { at: 0.5, rgb: [40, 46, 60] },
    { at: 1.5, rgb: [120, 92, 10] },
    { at: 3, rgb: [170, 78, 16] },
    { at: 4.8, rgb: [170, 24, 24] },
  ],
};
/** One colour for each quarter of a person per square metre, 0 to 6. */
const DOT: { [T in Theme]: string[] } = { dark: [], light: [] };
for (const theme of ["dark", "light"] as const) {
  const stops = DOT_STOPS[theme];
  for (let step = 0; step <= 24; step++) {
    const density = step / 4;
    let i = 1;
    while (i < stops.length - 1 && density > stops[i].at) i += 1;
    const t = Math.min(1, Math.max(0, (density - stops[i - 1].at) / (stops[i].at - stops[i - 1].at)));
    const mixed = stops[i - 1].rgb.map((from, c) => Math.round(from + (stops[i].rgb[c] - from) * t));
    DOT[theme].push(`rgb(${mixed.join(",")})`);
  }
}

/** The colour for a number of people per square metre: [red, green, blue, alpha], each 0 to 255. */
function heatOf(theme: Theme, density: number, out: Uint8ClampedArray, at: number) {
  const ramp = RAMP[theme];
  let i = 1;
  while (i < ramp.length - 1 && density > ramp[i].at) i += 1;
  const a = ramp[i - 1];
  const b = ramp[i];
  const t = Math.min(1, Math.max(0, (density - a.at) / (b.at - a.at)));
  out[at] = a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t;
  out[at + 1] = a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t;
  out[at + 2] = a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t;
  out[at + 3] = 255 * (a.alpha + (b.alpha - a.alpha) * t);
}

/** People per square metre on each square, softened a little so the heat has no hard square edges. */
function softened(people: Uint16Array, cols: number, rows: number, metres: number): Float32Array {
  let from = new Float32Array(people.length);
  for (let i = 0; i < people.length; i++) from[i] = people[i] / metres;
  let to = new Float32Array(people.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
            const weight = dr === 0 && dc === 0 ? 4 : dr === 0 || dc === 0 ? 2 : 1;
            sum += from[rr * cols + cc] * weight;
            n += weight;
          }
        }
        to[r * cols + c] = sum / n;
      }
    }
    [from, to] = [to, from];
  }
  return from;
}

type Patch = { key: string; x: number; y: number; people: number; packed: boolean };

/** The crowded patches: squares over the mark that touch each other, as one patch each. */
function patches(people: Uint16Array, cols: number, rows: number, cell: number): Patch[] {
  const over = CROWDED * cell * cell;
  const seen = new Uint8Array(people.length);
  const found: Patch[] = [];
  const stack: number[] = [];
  for (let start = 0; start < people.length; start++) {
    if (seen[start] || people[start] <= over) continue;
    let squares = 0;
    let all = 0;
    let sx = 0;
    let sy = 0;
    let most = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const at = stack.pop()!;
      const n = people[at];
      const col = at % cols;
      const row = (at - col) / cols;
      squares += 1;
      all += n;
      sx += n * (col + 0.5) * cell;
      sy += n * (row + 0.5) * cell;
      if (n > most) most = n;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c = col + dc;
        const r = row + dr;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const to = r * cols + c;
        if (seen[to] || people[to] <= over) continue;
        seen[to] = 1;
        stack.push(to);
      }
    }
    if (squares < PATCH_SQUARES || all < PATCH_PEOPLE) continue;
    const x = sx / all;
    const y = sy / all;
    // Named by where it is, roughly, so a patch keeps its label while it grows or drifts.
    found.push({ key: `${Math.round(x / 60)}:${Math.round(y / 60)}`, x, y, people: all, packed: most > 4 * cell * cell });
  }
  const used = new Set<string>();
  for (const patch of found) {
    while (used.has(patch.key)) patch.key += "+";
    used.add(patch.key);
  }
  return found;
}

// Where each person of a square stands: a sequence that fills a square evenly however many of it are used,
// so 30 people are spread as evenly as 300, and adding one never moves the others.
const SPOTS = 600;
const SPOT_X = new Float32Array(SPOTS);
const SPOT_Y = new Float32Array(SPOTS);
/** A small push off that even spot, different for every person, so a crowd does not look like a woven cloth. */
const NUDGE_X = new Float32Array(SPOTS);
const NUDGE_Y = new Float32Array(SPOTS);
{
  let seed = 20261212;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5;
  for (let i = 0; i < SPOTS; i++) {
    SPOT_X[i] = (0.5 + (i + 1) * 0.7548776662466927) % 1;
    SPOT_Y[i] = (0.5 + (i + 1) * 0.5698402909980532) % 1;
    NUDGE_X[i] = next();
    NUDGE_Y[i] = next();
  }
}

/** A number from 0 to 1 that is always the same for the same square. */
function chance(square: number, salt: number): number {
  let n = Math.imul(square + 1, 374761393) ^ Math.imul(salt + 1, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function CrowdCanvas({
  crowd, box, theme, scale, ox, oy, zoom, view, near = false, heat = true, people = true, teams,
}: {
  crowd: CrowdState;
  /** The part of the plan the map shows, in metres. */
  box: Box;
  theme: Theme;
  /** Pixels per metre of this layer, before the camera's zoom. */
  scale: number;
  /** Where the corner of `box` sits in this layer, in pixels. */
  ox: number;
  oy: number;
  /** The camera's zoom. */
  zoom: number;
  /** The part of the plan on the screen now, in metres. */
  view: Box;
  /** Always draw the people (a responder walking through them). */
  near?: boolean;
  heat?: boolean;
  people?: boolean;
  /** Where the teams are: in a loose crowd the people right next to a team give it a little room. */
  teams?: Point[];
}) {
  const { cell, cols, rows } = crowd;
  const counts = useMemo(() => unpackPeople(crowd.people, cols * rows), [crowd.people, cols, rows]);
  const marks = useMemo(() => patches(counts, cols, rows, cell), [counts, cols, rows, cell]);

  const perMetre = scale * zoom;
  const mix = !people ? 0 : near ? 1 : Math.min(1, Math.max(0, (perMetre - PEOPLE_FROM) / (PEOPLE_FULL - PEOPLE_FROM)));

  // --- Heat: one pixel a square, stretched smooth by the browser, eased from the last second to this one.
  const heatCanvas = useRef<HTMLCanvasElement | null>(null);
  const heatFrom = useRef<Float32Array | null>(null);
  const heatTo = useRef<Float32Array | null>(null);
  const heatSince = useRef(0);
  const heatNow = useRef<Float32Array | null>(null);
  useEffect(() => {
    const next = softened(counts, cols, rows, cell * cell);
    heatFrom.current = heatNow.current && heatNow.current.length === next.length ? heatNow.current.slice() : next;
    heatTo.current = next;
    heatSince.current = performance.now();
  }, [counts, cols, rows, cell]);
  useEffect(() => {
    const el = heatCanvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !heat) return;
    el.width = cols;
    el.height = rows;
    const image = ctx.createImageData(cols, rows);
    let done = false;
    const paint = () => {
      const from = heatFrom.current;
      const to = heatTo.current;
      if (!from || !to || to.length !== cols * rows) return;
      const t = Math.min(1, (performance.now() - heatSince.current) / 1000);
      if (t >= 1 && done) return;
      done = t >= 1;
      const now = heatNow.current && heatNow.current.length === to.length ? heatNow.current : (heatNow.current = new Float32Array(to.length));
      for (let i = 0; i < to.length; i++) {
        now[i] = from[i] + (to[i] - from[i]) * t;
        heatOf(theme, now[i], image.data, i * 4);
      }
      ctx.putImageData(image, 0, 0);
    };
    const restart = () => { done = false; paint(); };
    restart();
    const timer = setInterval(() => { if (performance.now() - heatSince.current < 1200) done = false; paint(); }, 125);
    return () => clearInterval(timer);
  }, [cols, rows, theme, heat]);

  // --- People: only the part of the plan on the screen, at the screen's own sharpness.
  const dotCanvas = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ counts, view, perMetre, teams, mix });
  useEffect(() => {
    live.current = { counts, view, perMetre, teams, mix };
  });
  // The stretch of the plan the canvas covers: the screen and a margin, on whole squares, inside the grid.
  const cover = useMemo(() => {
    const pad = Math.max(view.w, view.h) * 0.15;
    const c0 = Math.max(0, Math.floor((view.x - pad) / cell));
    const r0 = Math.max(0, Math.floor((view.y - pad) / cell));
    const c1 = Math.min(cols, Math.ceil((view.x + view.w + pad) / cell));
    const r1 = Math.min(rows, Math.ceil((view.y + view.h + pad) / cell));
    return { c0, r0, c1: Math.max(c0, c1), r1: Math.max(r0, r1) };
  }, [view.x, view.y, view.w, view.h, cell, cols, rows]);
  const shown = mix > 0;
  useEffect(() => {
    const el = dotCanvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !shown) return;
    const { c0, r0, c1, r1 } = cover;
    const wide = (c1 - c0) * cell;
    const high = (r1 - r0) * cell;
    if (wide <= 0 || high <= 0) return;
    // Canvas pixels per metre: what the screen shows, but never a canvas too large to paint ten times a second.
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    const k = Math.min(perMetre * sharp, 2600 / Math.max(wide, high));
    el.width = Math.max(1, Math.round(wide * k));
    el.height = Math.max(1, Math.round(high * k));
    const size = Math.max(1.15 * (k / perMetre), 0.3 * k); // a person from above, drawn a little small; never under a screen pixel
    const room = Math.max(4, ((cell * k) / (size * 1.5)) ** 2); // dots that fit in a square with air between them
    const start = performance.now();

    const paint = () => {
      const { counts: n, teams: crews } = live.current;
      const t = (performance.now() - start) / 1000;
      ctx.clearRect(0, 0, el.width, el.height);
      // If the picture would hold too many dots, every square shows the same share of its people.
      let wanted = 0;
      for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) wanted += Math.min(n[r * cols + c], room, SPOTS);
      const share = wanted > MOST_DOTS ? MOST_DOTS / wanted : 1;
      for (let r = r0; r < r1; r++) {
        for (let c = c0; c < c1; c++) {
          const square = r * cols + c;
          const here = n[square];
          if (here === 0) continue;
          const draw = Math.max(1, Math.round(Math.min(here, room, SPOTS) * share));
          const density = here / (cell * cell);
          ctx.fillStyle = DOT[theme][Math.min(24, Math.round(density * 4))];
          ctx.globalAlpha = 0.9;
          // Each person keeps to their own patch of the square: the more people, the smaller the patch.
          const patch = 0.7 / Math.sqrt(draw);
          const turn = Math.floor(chance(square, 4) * SPOTS);
          const shiftX = chance(square, 1);
          const shiftY = chance(square, 2);
          const phase = chance(square, 3) * 6.283;
          // Standing people sway a little; shoulder to shoulder they hardly can.
          const sway = density > 3.5 ? 0.06 : density > 1.5 ? 0.15 : 0.28;
          // In a loose crowd the people right beside a team step back a pace. In a packed one nobody can.
          let crew: Point | null = null;
          if (crews && density < 1.5) {
            for (const one of crews) {
              if (Math.abs(one.x - (c + 0.5) * cell) < cell && Math.abs(one.y - (r + 0.5) * cell) < cell) crew = one;
            }
          }
          for (let i = 0; i < draw; i++) {
            const j = (i + turn) % SPOTS;
            let x = (c + ((SPOT_X[i] + shiftX + NUDGE_X[j] * patch + 1) % 1)) * cell + sway * Math.sin(t * 0.7 + phase + i * 2.4);
            let y = (r + ((SPOT_Y[i] + shiftY + NUDGE_Y[j] * patch + 1) % 1)) * cell + sway * Math.cos(t * 0.55 + phase + i * 1.7);
            if (crew) {
              const dx = x - crew.x;
              const dy = y - crew.y;
              const gap = Math.hypot(dx, dy);
              if (gap < 1.2 && gap > 0.01) {
                x = crew.x + (dx / gap) * 1.2;
                y = crew.y + (dy / gap) * 1.2;
              }
            }
            ctx.fillRect((x - c0 * cell) * k - size / 2, (y - r0 * cell) * k - size / 2, size, size);
          }
        }
      }
    };
    paint();
    const timer = setInterval(paint, 140);
    return () => clearInterval(timer);
  }, [shown, cover, perMetre, cell, cols, theme]);

  const place = (x: number, y: number) => ({ left: ox + (x - box.x) * scale, top: oy + (y - box.y) * scale });
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }} aria-hidden>
      {heat ? (
        <canvas ref={heatCanvas} style={{
          position: "absolute", ...place(0, 0), width: cols * cell * scale, height: rows * cell * scale,
          opacity: 1 - 0.65 * mix, transition: "opacity 300ms ease",
          // One pixel is one 10 m square: a blur of about a square melts the squares into heat.
          filter: `blur(${Math.max(2, cell * scale * 0.9).toFixed(1)}px)`,
        }} />
      ) : null}
      {shown ? (
        <canvas ref={dotCanvas} style={{
          position: "absolute", ...place(cover.c0 * cell, cover.r0 * cell),
          width: (cover.c1 - cover.c0) * cell * scale, height: (cover.r1 - cover.r0) * cell * scale,
          opacity: mix, transition: "opacity 300ms ease",
        }} />
      ) : null}
      {heat && mix < 1 ? marks.map((patch) => (
        <div key={patch.key} style={{
          position: "absolute", ...place(patch.x, patch.y), opacity: 1 - mix,
          transform: `translate(-50%, -50%) scale(${1 / zoom})`,
          transition: "left 1s linear, top 1s linear, opacity 300ms ease, transform 160ms ease-out",
          display: "flex", alignItems: "center", gap: 5, whiteSpace: "nowrap",
          padding: "3px 8px 3px 6px", borderRadius: 999, fontSize: 11, fontWeight: 600, lineHeight: 1.2,
          color: theme === "dark" ? "#e8ebf2" : "#171b26",
          background: theme === "dark" ? "rgba(11,14,20,0.82)" : "rgba(255,255,255,0.9)",
          boxShadow: `0 0 0 1px ${theme === "dark" ? "rgba(255,255,255,0.16)" : "rgba(23,27,38,0.18)"}, 0 4px 14px rgba(0,0,0,0.35)`,
        }}>
          <span style={{ width: 7, height: 7, borderRadius: 999, background: patch.packed ? "#e02424" : "#c9481f" }} />
          ≈ {(Math.round(patch.people / 100) * 100).toLocaleString("en-US")}
        </div>
      )) : null}
    </div>
  );
}
