"use client";

// The one drawing of the site, used by the admin page and the responder page.
// Metres are the drawing's own units (the SVG view box is the site), so
// nothing from the backend needs converting.
//
// Layers, bottom to top: ground, staff lanes, emergency lanes, crowd heat,
// landmarks, crowd dots, warnings, route, teams, cases.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Cctv, DoorOpen, Droplet, Radio, Utensils, type LucideIcon } from "lucide-react";
import type { Place, Point, Route, Site, State } from "@/lib/shapes";
import { COLOUR_HEX, KIND, STATUS, TEAM } from "@/components/labels";

/** The walkable layer: one character per square. '#' blocked, '.' public, 'e' emergency lane, 's' staff only. */
export type Walkable = { cell: number; cols: number; rows: number; grid: string[] };
/** A Sylo: a tall pole with a light on top, at a fixed spot on the site. */
export type Pole = { id: string; label: string; x: number; y: number };
export type SiteWithGround = Site & { walkable?: Walkable; poles?: Pole[] };

/** How close to a team's way a pole must stand to light up, in metres. */
const POLE_REACH = 25;
/** How fast the running light travels along the poles, in metres a second, and how long one round takes. */
const LIGHT_SPEED = 90;
const LIGHT_ROUND = 2.4;

/** The poles along a way: each with how far it is from the end of the way, so the light can run towards the person. */
function polesAlong(poles: Pole[], points: Point[]): { pole: Pole; toEnd: number }[] {
  if (points.length < 2) return [];
  const after: number[] = new Array(points.length).fill(0); // metres from each point to the end
  for (let i = points.length - 2; i >= 0; i--) {
    after[i] = after[i + 1] + Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  const out: { pole: Pole; toEnd: number }[] = [];
  for (const pole of poles) {
    let best = Infinity;
    let toEnd = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((pole.x - a.x) * (b.x - a.x) + (pole.y - a.y) * (b.y - a.y)) / len2));
      const d = Math.hypot(pole.x - (a.x + (b.x - a.x) * t), pole.y - (a.y + (b.y - a.y) * t));
      if (d < best) {
        best = d;
        toEnd = after[i] - Math.sqrt(len2) * t;
      }
    }
    if (best <= POLE_REACH) out.push({ pole, toEnd });
  }
  return out;
}

type Theme = "light" | "dark";

const PALETTE: { [T in Theme]: { outside: string; ground: string; staff: string; lane: string; stage: string; stageInk: string; ink: string; dot: string; heat: string[] } } = {
  light: {
    outside: "#e3e6ec",
    ground: "#fbfaf5",
    staff: "#cdd5e3",
    lane: "#ffdcae",
    stage: "#1f2430",
    stageInk: "#ffffff",
    ink: "#171b26",
    dot: "rgba(23,27,38,0.55)",
    heat: ["", "#cfe8c9", "#fde272", "#fda94f", "#f4622a", "#c81e1e"],
  },
  dark: {
    outside: "#0b0e14",
    ground: "#242b39",
    staff: "#33405e",
    lane: "#5c4526",
    stage: "#05070b",
    stageInk: "#e8ebf2",
    ink: "#e8ebf2",
    dot: "rgba(232,235,242,0.7)",
    heat: ["", "#22402e", "#8a7a2a", "#b0642a", "#c9481f", "#e02424"],
  },
};

const PLACE_ICON: { [type: string]: { Icon: LucideIcon; hex: string } } = {
  food: { Icon: Utensils, hex: "#b45309" },
  service: { Icon: Droplet, hex: "#0e7490" },
  entrance: { Icon: DoorOpen, hex: "#15803d" },
  hub: { Icon: Radio, hex: "#6d28d9" },
};

/** Fixed offsets inside a circle of radius 1, made once, for spreading the drawn dots around a real one. */
const SPREAD: [number, number][] = (() => {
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
function CrowdCanvas({ dots, per, box, colour }: { dots: Point[]; per: number; box: { x: number; y: number; w: number; h: number }; colour: string }) {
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

/** How long a mark or the map takes to glide to its new place: a little longer than the second between updates, so it never stops and starts. */
const GLIDE = "1.15s";

const PLACE_WORD: { [type: string]: string } = { food: "Food and drink", service: "Water and toilets", entrance: "Entrance", hub: "Control room" };

const centre = (p: Place) => ({ x: p.x + p.width / 2, y: p.y + p.height / 2 });

/** One SVG path for every square of the grid that passes the test. Runs along a row are joined. */
function squares(w: Walkable, test: (ch: string) => boolean): string {
  let d = "";
  for (let r = 0; r < w.rows; r++) {
    const row = w.grid[r];
    let c = 0;
    while (c < w.cols) {
      if (!test(row[c])) {
        c++;
        continue;
      }
      const start = c;
      while (c < w.cols && test(row[c])) c++;
      d += `M${start * w.cell},${r * w.cell}h${(c - start) * w.cell}v${w.cell}h${-(c - start) * w.cell}z`;
    }
  }
  return d;
}

/** The part of the plan that holds something, so the drawing is not mostly empty edge. */
function frame(site: SiteWithGround): { x: number; y: number; w: number; h: number } {
  const w = site.walkable;
  if (!w) return { x: 0, y: 0, w: site.width, h: site.height };
  let x0 = w.cols, y0 = w.rows, x1 = 0, y1 = 0;
  for (let r = 0; r < w.rows; r++) {
    for (let c = 0; c < w.cols; c++) {
      if (w.grid[r][c] === "#") continue;
      if (c < x0) x0 = c;
      if (c > x1) x1 = c;
      if (r < y0) y0 = r;
      if (r > y1) y1 = r;
    }
  }
  if (x1 < x0) return { x: 0, y: 0, w: site.width, h: site.height };
  const pad = 25;
  const x = Math.max(0, x0 * w.cell - pad);
  const y = Math.max(0, y0 * w.cell - pad);
  return {
    x,
    y,
    w: Math.min(site.width, (x1 + 1) * w.cell + pad) - x,
    h: Math.min(site.height, (y1 + 1) * w.cell + pad) - y,
  };
}

export function SiteMap({
  site,
  state,
  route,
  selectedCase,
  onSelectCase,
  routes,
  onPickPoint,
  marker,
  dotsPer = 5,
  focusTeam,
  theme = "light",
  compact = false,
  follow = false,
  inset,
  focus,
  callout,
  onSelectTeam,
  hide,
  cameraPlaces,
  chrome = "plain",
  className,
}: {
  site: SiteWithGround;
  state: State | null;
  route?: Route | null;
  selectedCase?: string | null;
  onSelectCase?: (id: string) => void;
  /** More routes to draw, one per case on the way (the admin map). */
  routes?: Route[];
  /** A tap on the map, in metres on the site plan. */
  onPickPoint?: (p: Point) => void;
  /** A chosen spot to mark. */
  marker?: Point | null;
  /** How many small dots to draw for each dot the backend sends. The people are the same; they are only drawn finer. */
  dotsPer?: number;
  /** A team to mark, so a responder finds itself. In follow mode it is drawn as an arrow. */
  focusTeam?: string | null;
  theme?: Theme;
  /** For phones: larger marks, thicker route. */
  compact?: boolean;
  /** For a responder on the way: the map stays under them like a navigation app, the way ahead pointing up. */
  follow?: boolean;
  /** Screen pixels to keep clear on each side (for panels that float over the map). The site is fitted into what is left. */
  inset?: { top?: number; right?: number; bottom?: number; left?: number };
  /** A spot the camera eases to (in metres on the plan). `cx`/`cy` say where on the screen it should land, 0 to 1. Null eases back to the whole site. */
  focus?: { key: string; x: number; y: number; zoom?: number; cx?: number; cy?: number } | null;
  /** A small card pinned to a spot on the plan; it stays on that spot while the map moves. */
  callout?: { x: number; y: number; node: React.ReactNode } | null;
  onSelectTeam?: (id: string) => void;
  /** Layers to leave out. */
  hide?: { dots?: boolean; heat?: boolean; poles?: boolean; staff?: boolean };
  /** Places whose level comes from a camera now: each gets a small camera mark. */
  cameraPlaces?: string[];
  /** "glass": the zoom buttons and labels in the look of the control room. */
  chrome?: "plain" | "glass";
  className?: string;
}) {
  const soft = useId().replace(/[^a-zA-Z0-9]/g, "");
  const c = PALETTE[theme];
  const box = useMemo(() => frame(site), [site]);
  const byId = useMemo(() => new Map(site.places.map((p) => [p.id, p])), [site]);

  // The size of the map on the screen, in pixels.
  const holder = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  // How the whole site sits in that space before any zoom: pixels per metre, and the margins.
  const padL = follow ? 0 : inset?.left ?? 0;
  const padR = follow ? 0 : inset?.right ?? 0;
  const padT = follow ? 0 : inset?.top ?? 0;
  const padB = follow ? 0 : inset?.bottom ?? 0;
  const roomW = Math.max(1, size.w - padL - padR);
  const roomH = Math.max(1, size.h - padT - padB);
  const fit = size.w && size.h ? Math.min(roomW / box.w, roomH / box.h) : 0;
  const left = padL + (roomW - box.w * fit) / 2;
  const top = padT + (roomH - box.h * fit) / 2;

  // --- The camera that follows a responder ---------------------------------
  // Where the team is, which way the route goes next, and how much is left.
  const pts = route?.points;
  const following = follow && !!pts && pts.length > 1 && fit > 0;
  const me = focusTeam ? state?.teams.find((t) => t.id === focusTeam) ?? null : null;
  const [turn, setTurn] = useState(0); // degrees; kept continuous so the map never spins the long way round
  const turned = useRef(false);
  const aim = useMemo(() => {
    if (!pts || pts.length < 2) return null;
    const p0 = pts[0];
    let ahead = pts[1];
    let walked = 0;
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const leg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      total += leg;
      if (walked < 30) {
        walked += leg;
        ahead = pts[i];
      }
    }
    return { x: p0.x, y: p0.y, rot: -90 - (Math.atan2(ahead.y - p0.y, ahead.x - p0.x) * 180) / Math.PI, left: total };
  }, [pts]);
  useEffect(() => {
    if (!aim) return;
    // The map swings round gently: each second it covers a little over half of what is left to turn.
    const part = turned.current ? 0.55 : 1; // the first time, all the way at once
    turned.current = true;
    setTurn((old) => old + ((((aim.rot - old) % 360) + 540) % 360 - 180) * part);
  }, [aim]);
  // The first picture is placed at once; only after that does the map glide.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!following) return;
    const t = setTimeout(() => setSettled(true), 300);
    return () => { clearTimeout(t); setSettled(false); turned.current = false; };
  }, [following]);
  // The way the team is really moving, from its last two positions, for the arrow.
  const [heading, setHeading] = useState<number | null>(null); // degrees on the plan; continuous
  const lastSpot = useRef<Point | null>(null);
  const meX = me?.x;
  const meY = me?.y;
  useEffect(() => {
    if (meX === undefined || meY === undefined) return;
    const before = lastSpot.current;
    lastSpot.current = { x: meX, y: meY };
    if (!before || Math.hypot(meX - before.x, meY - before.y) < 0.5) return;
    const to = (Math.atan2(meY - before.y, meX - before.x) * 180) / Math.PI + 90;
    setHeading((old) => (old === null ? to : old + ((((to - old) % 360) + 540) % 360) - 180));
  }, [meX, meY]);
  // Metres shown across the screen. Steady, so the map is drawn once and then only slides and turns.
  const span = 190;
  // In follow mode the drawing is laid out this many times larger, instead of being stretched: it stays sharp.
  const grow = following ? size.w / (span * fit) : 1;
  // The point the camera holds: the team itself (the same position its arrow glides to), or the route's start.
  const hold = me ?? aim;

  // --- Zoom and drag by hand (when not following) --------------------------
  const [zoom, setZoom] = useState({ z: 1, x: 0, y: 0 });
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const [moving, setMoving] = useState(false);

  // The camera eases to a chosen spot, and back to the whole site when there is none.
  const [glide, setGlide] = useState(false);
  const focused = useRef(false);
  const focusKey = focus?.key ?? null;
  const fx = focus?.x;
  const fy = focus?.y;
  const fz = focus?.zoom ?? 2.2;
  const fcx = focus?.cx ?? 0.5;
  const fcy = focus?.cy ?? 0.5;
  useEffect(() => {
    if (follow || fit <= 0) return;
    const want = focusKey !== null && fx !== undefined && fy !== undefined;
    if (!want && !focused.current) return;
    let to = { z: 1, x: 0, y: 0 };
    if (want) {
      const px = left + (fx - box.x) * fit;
      const py = top + (fy - box.y) * fit;
      to = { z: fz, x: size.w * fcx - px * fz, y: size.h * fcy - py * fz };
    }
    // On the next frame, so the slow glide is switched on in the same paint as the move.
    const frame = requestAnimationFrame(() => {
      focused.current = want;
      setGlide(true);
      setZoom(to);
    });
    const timer = setTimeout(() => setGlide(false), 800);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [follow, focusKey, fx, fy, fz, fcx, fcy, fit, left, top, box.x, box.y, size.w, size.h]);

  function zoomAt(factor: number, cx: number, cy: number) {
    setZoom((old) => {
      const z = Math.min(8, Math.max(1, old.z * factor));
      if (z === 1) return { z: 1, x: 0, y: 0 };
      const k = z / old.z;
      return { z, x: cx - (cx - old.x) * k, y: cy - (cy - old.y) * k };
    });
  }
  const local = (e: { clientX: number; clientY: number }) => {
    const r = holder.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function down(e: React.PointerEvent) {
    if (following) return;
    fingers.current.set(e.pointerId, local(e));
    dragged.current = false;
  }
  function move(e: React.PointerEvent) {
    const before = fingers.current.get(e.pointerId);
    if (following || !before) return;
    const now = local(e);
    const all = [...fingers.current.entries()];
    if (all.length === 2) {
      // Two fingers: pinch.
      const other = all.find(([id]) => id !== e.pointerId)![1];
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(now.x - other.x, now.y - other.y);
      if (was > 0) zoomAt(is / was, (now.x + other.x) / 2, (now.y + other.y) / 2);
      dragged.current = true;
    } else if (zoom.z > 1) {
      const dx = now.x - before.x;
      const dy = now.y - before.y;
      if (Math.abs(dx) + Math.abs(dy) > 0) {
        if (!dragged.current && Math.hypot(dx, dy) > 3) {
          dragged.current = true;
          setMoving(true);
          holder.current?.setPointerCapture(e.pointerId);
        }
        if (dragged.current) setZoom((old) => ({ ...old, x: old.x + dx, y: old.y + dy }));
      }
    }
    if (dragged.current || all.length === 2) fingers.current.set(e.pointerId, now);
  }
  function up(e: React.PointerEvent) {
    fingers.current.delete(e.pointerId);
    setMoving(false);
  }

  // One number for every size on the map: a hundredth of what is on screen, in metres.
  const u = following ? span / 100 : Math.max(box.w, box.h) / 100 / Math.sqrt(zoom.z);
  const big = compact ? (following ? 2.3 : 1.6) : 1; // phones need larger marks

  const camera: React.CSSProperties = following && hold
    ? {
        width: size.w * grow,
        height: size.h * grow,
        transform: `translate(${size.w / 2}px, ${size.h * 0.72}px) rotate(${turn}deg) translate(${-(left + (hold.x - box.x) * fit) * grow}px, ${-(top + (hold.y - box.y) * fit) * grow}px)`,
        transition: settled ? `transform ${GLIDE} linear` : "none",
        willChange: "transform",
      }
    : { width: "100%", height: "100%", transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.z})`, transition: moving ? "none" : glide ? "transform 720ms cubic-bezier(0.22, 1, 0.36, 1)" : "transform 160ms ease-out" };
  /** Keeps a label or an icon upright while the map turns under it. */
  const keepUp = (x: number, y: number): React.CSSProperties | undefined =>
    following ? { transform: `translate(${x}px, ${y}px) rotate(${-turn}deg) translate(${-x}px, ${-y}px)`, transition: `transform ${GLIDE} linear` } : undefined;
  // Each layer of the drawing is its own picture, so the moving marks never make the ground redraw.
  const layer: React.CSSProperties = { position: "absolute", inset: 0, display: "block", willChange: following ? "transform" : undefined };

  // A small label that follows the pointer: which team, which place, which request.
  const [tip, setTip] = useState<{ x: number; y: number; title: string; more?: string } | null>(null);
  const hint = (title: string, more?: string) => ({
    onPointerEnter: (e: React.PointerEvent) => setTip({ ...local(e), title, more }),
    onPointerMove: (e: React.PointerEvent) => setTip({ ...local(e), title, more }),
    onPointerLeave: () => setTip(null),
  });

  // The ground never changes, so it is worked out once.
  const ground = useMemo(() => {
    const w = site.walkable;
    if (!w) return null;
    return {
      all: squares(w, (ch) => ch !== "#"),
      staff: squares(w, (ch) => ch === "s"),
      lane: squares(w, (ch) => ch === "e"),
    };
  }, [site]);

  const dots = useMemo(() => {
    if (!state || dotsPer > 10) return ""; // very many dots are painted on a canvas instead (CrowdCanvas)
    let d = "";
    // The extra dots sit around the real one, at a fixed place for each, so they do not flicker.
    state.dots.forEach((p, i) => {
      d += `M${p.x.toFixed(1)},${p.y.toFixed(1)}h0`;
      for (let j = 1; j < dotsPer; j++) {
        const [ox, oy] = SPREAD[(i * 131 + j * 17) % SPREAD.length];
        d += `M${(p.x + ox * 14).toFixed(1)},${(p.y + oy * 14).toFixed(1)}h0`;
      }
    });
    return d;
  }, [state, dotsPer]);
  const manyDots = dotsPer > 10;

  // "Too tight" reports are drawn as one count per place, not as a pin each.
  const cases = (state?.cases ?? []).filter((k) => k.status !== "closed" && k.kind !== "tight");
  const tight = new Map<string, number>();
  for (const k of state?.cases ?? []) {
    if (k.kind === "tight" && k.status !== "closed") tight.set(k.place, (tight.get(k.place) ?? 0) + 1);
  }
  const allRoutes = [...(routes ?? []).filter((r) => r.case !== route?.case), ...(route ? [route] : [])];
  const routeHex = (r: Route) => {
    const k = cases.find((one) => one.id === r.case);
    return k ? COLOUR_HEX[k.colour] : "#e23d14";
  };

  // The Sylo poles. Those along the way of a team that is going to a caller are lit in the case's colour.
  // The way starts where the team is now, so a pole the team has passed goes dark by itself.
  const lit = new Map<string, { hex: string; toEnd: number }>();
  for (const r of allRoutes) {
    const k = cases.find((one) => one.id === r.case);
    if (!k || k.status !== "assigned" || !k.blink) continue;
    for (const { pole, toEnd } of polesAlong(site.poles ?? [], r.points)) {
      if (!lit.has(pole.id)) lit.set(pole.id, { hex: COLOUR_HEX[k.colour], toEnd });
    }
  }

  function pick(e: React.MouseEvent<SVGSVGElement>) {
    if (!onPickPoint || dragged.current) return;
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return;
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    onPickPoint({ x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 });
  }

  return (
    <div
      ref={holder}
      className={className}
      style={{ position: "relative", overflow: "hidden", background: c.outside, touchAction: following || zoom.z === 1 ? "pan-y" : "none" }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={following ? undefined : (e) => { const at = local(e); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, at.x, at.y); }}
    >
    <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", ...camera }}>
    <div style={{ position: "absolute", left: padL, top: padT, right: padR, bottom: padB, transition: "left 320ms ease, right 320ms ease" }}>
    {/* 1. The ground: drawn once. */}
    <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} width="100%" height="100%" style={layer} aria-hidden>
      <defs>
        {/* Blur, then cut the edge sharp again: the 10 m squares melt into rounded ground. */}
        <filter id={soft} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="7" />
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -11" />
        </filter>
        <filter id={`${soft}heat`} x="-5%" y="-5%" width="110%" height="110%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>

      {/* Ground */}
      {ground ? (
        <>
          <path d={ground.all} fill={c.ground} filter={`url(#${soft})`} />
          {hide?.staff ? null : <path d={ground.staff} fill={c.staff} filter={`url(#${soft})`} />}
          {hide?.staff ? null : <path d={ground.lane} fill={c.lane} filter={`url(#${soft})`} opacity={0.9} />}
        </>
      ) : (
        <g filter={`url(#${soft})`}>
          {site.paths.map((path, i) => {
            const a = byId.get(path.from);
            const b = byId.get(path.to);
            if (!a || !b) return null;
            const A = centre(a);
            const B = centre(b);
            return (
              <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} strokeLinecap="round"
                stroke={path.use === "service" ? c.staff : path.use === "emergency" ? c.lane : c.ground}
                strokeWidth={Math.max(path.width, 14)} />
            );
          })}
          {site.places.filter((p) => p.type !== "stage").map((p) => (
            <rect key={p.id} x={p.x - 6} y={p.y - 6} width={p.width + 12} height={p.height + 12}
              fill={p.type === "backstage" || p.type === "gate" || p.type === "hub" ? c.staff : c.ground} />
          ))}
        </g>
      )}

      {/* Crowd heat: fields always, other public places only when they fill up.
          A light blur lets neighbouring zones run into each other, like heat, not boxes. */}
      <g filter={`url(#${soft}heat)`}>
      {(hide?.heat ? [] : site.places).map((p) => {
        const level = state?.level[p.id] ?? 1;
        if (p.type === "arena") {
          return <rect key={p.id} x={p.x} y={p.y} width={p.width} height={p.height} rx={6} fill={c.heat[level]} style={compact ? undefined : { transition: "fill 1.2s ease" }} />;
        }
        if (level >= 3 && p.type !== "stage" && p.type !== "backstage" && p.type !== "gate") {
          return <rect key={p.id} x={p.x} y={p.y} width={p.width} height={p.height} rx={9} fill={c.heat[level]} opacity={0.75} style={compact ? undefined : { transition: "fill 1.2s ease" }} />;
        }
        return null;
      })}
      </g>
      {site.places.filter((p) => p.type === "stage").map((p) => (
        <rect key={p.id} x={p.x} y={p.y} width={p.width} height={p.height} rx={5} fill={c.stage} stroke={theme === "dark" ? "#3a4257" : "none"} strokeWidth={1.2} />
      ))}
    </svg>

    {/* 2. The crowd: redrawn once a second. A few thousand dots are one path; about 100,000 are painted on a canvas. */}
    <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} width="100%" height="100%" style={{ ...layer, pointerEvents: "none" }} aria-hidden>
      {manyDots && state && !hide?.dots ? (
        <foreignObject x={box.x} y={box.y} width={box.w} height={box.h} pointerEvents="none">
          <CrowdCanvas dots={state.dots} per={dotsPer} box={box} colour={c.dot} />
        </foreignObject>
      ) : null}
      <path
        d={hide?.dots ? "" : dots}
        style={compact || manyDots || !dots ? undefined : ({ d: `path("${dots}")`, transition: "d 1s linear" } as React.CSSProperties)}
        stroke={c.dot}
        strokeWidth={Math.max(1.2, u * 0.3)}
        strokeLinecap="round"
        fill="none"
      />
    </svg>

    {/* 3. Everything that moves or can be touched. */}
    <svg
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      width="100%"
      height="100%"
      style={{ ...layer, cursor: onPickPoint ? "crosshair" : zoom.z > 1 && !following ? "grab" : undefined }}
      onClick={onPickPoint ? pick : undefined}
      role="img"
      aria-label={`Map of ${site.name}`}
    >
      {/* Landmarks */}
      {site.places.map((p) => {
        const m = centre(p);
        if (p.type === "stage") {
          const upright = p.height > p.width * 1.5;
          const long = upright ? p.height : p.width;
          const short = upright ? p.width : p.height;
          return (
            <g key={p.id} pointerEvents="none">
              <text x={m.x} y={m.y} fill={c.stageInk} fontWeight={700} textAnchor="middle" dominantBaseline="central"
                fontSize={Math.min(16, short * 0.42, (long / p.name.length) * 1.7)}
                style={keepUp(m.x, m.y) ?? (upright ? { transform: `translate(${m.x}px, ${m.y}px) rotate(-90deg) translate(${-m.x}px, ${-m.y}px)` } : undefined)}>
                {p.name}
              </text>
            </g>
          );
        }
        if (p.type === "medical" || p.type === "security") {
          // The post itself: a quiet ring. The team standing on it is drawn above, larger.
          return (
            <g key={p.id} {...hint(p.name, "Post")}>
              <circle cx={m.x} cy={m.y} r={u * 0.7 * big} fill="transparent" stroke={p.type === "medical" ? TEAM.medic.hex : TEAM.security.hex} strokeWidth={u * 0.18 * big} strokeDasharray={`${u * 0.5} ${u * 0.3}`} opacity={0.7} />
            </g>
          );
        }
        const mark = PLACE_ICON[p.type];
        if (!mark) return null;
        const isEntrance = p.type === "entrance";
        if (compact && !isEntrance && !following) return null;
        const r = (isEntrance ? u * 1.7 : u * 1.15) * (compact ? 1.5 : 1);
        return (
          <g key={p.id} style={keepUp(m.x, m.y)} {...hint(p.name, PLACE_WORD[p.type])}>
            {isEntrance ? (
              <rect x={m.x - r} y={m.y - r} width={r * 2} height={r * 2} rx={r * 0.35} fill={mark.hex} stroke="#fff" strokeWidth={r * 0.14} />
            ) : (
              <circle cx={m.x} cy={m.y} r={r} fill={c.ground} stroke={mark.hex} strokeWidth={r * 0.22} />
            )}
            <mark.Icon x={m.x - r * 0.6} y={m.y - r * 0.6} width={r * 1.2} height={r * 1.2} color={isEntrance ? "#fff" : mark.hex} strokeWidth={2.6} />
            {isEntrance && !compact ? (
              <text x={m.x} y={m.y + r + u * 1.4} fill={c.ink} fontSize={u * 1.2} fontWeight={700} textAnchor="middle">
                {p.name}
              </text>
            ) : null}
          </g>
        );
      })}

      {/* Places whose level comes from a camera now */}
      {(cameraPlaces ?? []).map((id) => {
        const p = site.places.find((one) => one.id === id);
        if (!p) return null;
        const r = u * 0.85 * big;
        const x = p.x + p.width - r * 1.5;
        const y = p.y + r * 1.5;
        return (
          <g key={`cam-${id}`} style={keepUp(x, y)} {...hint(p.name, "Crowd level from a camera · AI estimate")}>
            <circle cx={x} cy={y} r={r} fill={c.ground} stroke="#e8ebf2" strokeWidth={r * 0.18} />
            <Cctv x={x - r * 0.6} y={y - r * 0.6} width={r * 1.2} height={r * 1.2} color="#e8ebf2" strokeWidth={2.4} />
          </g>
        );
      })}

      {/* Warnings */}
      {state?.warnings.map((w) => {
        const p = byId.get(w.place);
        if (!p) return null;
        const m = centre(p);
        const r = Math.max(p.width, p.height) / 2 + u * 0.8;
        return (
          <g key={w.place} pointerEvents="none">
            <circle cx={m.x} cy={m.y} r={r} fill="none" stroke="#e02424" strokeWidth={u * 0.3} strokeDasharray={`${u} ${u * 0.6}`} />
          </g>
        );
      })}

      {/* "Too tight" reports: one count per place */}
      {[...tight.entries()].map(([place, count]) => {
        const p = byId.get(place);
        if (!p) return null;
        const m = centre(p);
        const r = u * 1.3 * big;
        return (
          <g key={place} style={keepUp(m.x, m.y)} {...hint(p.name, `${count} "too tight" report${count === 1 ? "" : "s"}`)}>
            <circle cx={m.x} cy={m.y} r={r} fill={count >= 3 ? "#b91c1c" : "#fff"} stroke={count >= 3 ? "#fff" : "#b91c1c"} strokeWidth={r * 0.18} />
            <text x={m.x} y={m.y} fill={count >= 3 ? "#fff" : "#b91c1c"} fontSize={r * 1.05} fontWeight={800} textAnchor="middle" dominantBaseline="central">
              {count > 99 ? "99+" : count}
            </text>
          </g>
        );
      })}

      {/* The route */}
      {allRoutes.filter((r) => r.points.length > 1).map((r) => (
        <g key={r.case} pointerEvents="none" fill="none" strokeLinejoin="round" strokeLinecap="round">
          <polyline points={r.points.map((p) => `${p.x},${p.y}`).join(" ")} stroke={theme === "dark" ? "#000" : "#fff"} strokeWidth={u * (compact ? 2.2 : 1.3)} opacity={0.9} />
          <polyline points={r.points.map((p) => `${p.x},${p.y}`).join(" ")} stroke={routeHex(r)} strokeWidth={u * (compact ? 1.4 : 0.75)} strokeDasharray={`${u * 1.8} ${u * 1.4}`}>
            <animate attributeName="stroke-dashoffset" from={u * 3.2} to="0" dur="0.9s" repeatCount="indefinite" />
          </polyline>
        </g>
      ))}

      {/* Sylo poles: quiet dots. Along a team's way they light up one after another, towards the person. */}
      <style>{`@keyframes sylo-light { 0% { opacity: 0.95; transform: scale(1); } 45% { opacity: 0; transform: scale(2.6); } 100% { opacity: 0; transform: scale(2.6); } }`}</style>
      {(hide?.poles ? [] : site.poles ?? []).map((pole) => {
        const on = lit.get(pole.id);
        const r = u * (on ? 0.85 * big : compact ? 0.5 : 0.36);
        return (
          <g key={pole.id} {...hint(`Sylo ${pole.label}`, on ? "Lit: on a team's way" : "Light pole")}>
            {on ? (
              <circle cx={pole.x} cy={pole.y} r={r} fill={on.hex}
                style={{ transformBox: "fill-box", transformOrigin: "center", animation: `sylo-light ${LIGHT_ROUND}s linear infinite`, animationDelay: `${-(on.toEnd / LIGHT_SPEED) % LIGHT_ROUND}s` }} />
            ) : null}
            <circle cx={pole.x} cy={pole.y} r={r} fill={on ? on.hex : theme === "dark" ? "#0b0e14" : "#fff"} stroke={on ? "#fff" : theme === "dark" ? "#7b869c" : "#6b778c"} strokeWidth={r * (on ? 0.28 : 0.4)} />
          </g>
        );
      })}

      {/* A chosen spot */}
      {marker ? (
        <g pointerEvents="none">
          <circle cx={marker.x} cy={marker.y} r={u * 2.6 * big} fill="none" stroke="#fff" strokeWidth={u * 0.4 * big} />
          <circle cx={marker.x} cy={marker.y} r={u * 1.0 * big} fill="#e23d14" stroke="#fff" strokeWidth={u * 0.35 * big} />
        </g>
      ) : null}

      {/* Teams: a square badge each, so they never look like a place (circle) or a request (pulsing pin). */}
      {state?.teams.map((t) => {
        const kind = TEAM[t.kind];
        const free = t.status === "free";
        const mine = focusTeam === t.id;
        const r = u * 1.45 * big * (mine ? 1.15 : 1);
        const post = byId.get(t.place)?.name;
        return (
          // The team glides to its new position instead of jumping there each second.
          <g key={t.id} style={{ transform: `translate(${t.x}px, ${t.y}px)`, transition: `transform ${GLIDE} linear`, cursor: onSelectTeam ? "pointer" : undefined }}
            onClick={onSelectTeam ? (e) => { if (!dragged.current && !onPickPoint) { e.stopPropagation(); onSelectTeam(t.id); } } : undefined}
            {...hint(mine ? `${t.name} (you)` : t.name, `${kind.label} · ${free ? "free" : `on case ${t.case}`}${post ? ` · post: ${post}` : ""}`)}>
            {mine && following ? (
              // You, as an arrow that points the way you are really moving. At a corner the arrow turns first,
              // then the map swings round under it.
              <g style={{ transform: `rotate(${heading ?? -turn}deg)`, transition: "transform 0.5s ease-out" }}>
                <circle r={r * 1.9} fill={kind.hex} opacity={0.22} />
                <path d={`M0,${-r * 1.5} L${r * 1.15},${r * 1.15} L0,${r * 0.55} L${-r * 1.15},${r * 1.15} Z`} fill="#fff" stroke={kind.hex} strokeWidth={r * 0.28} strokeLinejoin="round" />
              </g>
            ) : (
              <g style={following ? { transform: `rotate(${-turn}deg)`, transition: `transform ${GLIDE} linear` } : undefined}>
                {mine ? <rect x={-r * 1.5} y={-r * 1.5} width={r * 3} height={r * 3} rx={r * 0.7} fill="none" stroke={kind.hex} strokeWidth={r * 0.2} /> : null}
                <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={r * 0.45} fill={free ? kind.hex : "#fff"} stroke={free ? "#fff" : kind.hex} strokeWidth={r * 0.18} />
                <kind.Icon x={-r * 0.62} y={-r * 0.62} width={r * 1.24} height={r * 1.24} color={free ? "#fff" : kind.hex} strokeWidth={2.6} />
              </g>
            )}
          </g>
        );
      })}

      {/* Requests: the largest mark on the map, in the case's colour, with what it is inside.
          Two rings breathe out slowly; it is not a strobe. */}
      {cases.map((k) => {
        const hex = COLOUR_HEX[k.colour];
        const r = u * 1.9 * big;
        const picked = selectedCase === k.id;
        const KindIcon = KIND[k.kind].Icon;
        return (
          <g key={k.id} onClick={onSelectCase ? () => { if (!dragged.current) onSelectCase(k.id); } : undefined} style={{ cursor: onSelectCase ? "pointer" : "default", ...keepUp(k.x, k.y) }}
            {...hint(KIND[k.kind].short, `${byId.get(k.place)?.name ?? k.place} · ${STATUS[k.status]}${k.team ? ` · ${state?.teams.find((t) => t.id === k.team)?.name ?? k.team}` : ""}`)}>
            {k.status !== "with_person"
              ? [0, 0.9].map((delay) => (
                  <circle key={delay} cx={k.x} cy={k.y} r={r} fill={hex} opacity={0}>
                    <animate attributeName="r" values={`${r};${r * 3.2}`} dur="1.8s" begin={`${delay}s`} repeatCount="indefinite" />
                    <animate attributeName="opacity" values="0.45;0" dur="1.8s" begin={`${delay}s`} repeatCount="indefinite" />
                  </circle>
                ))
              : null}
            {picked ? <circle cx={k.x} cy={k.y} r={r * 1.55} fill="none" stroke={c.ink} strokeWidth={r * 0.16} /> : null}
            <circle cx={k.x} cy={k.y} r={r * 1.14} fill={theme === "dark" ? "#000" : "#171b26"} />
            <circle cx={k.x} cy={k.y} r={r} fill={hex} stroke="#fff" strokeWidth={r * 0.2} />
            <KindIcon x={k.x - r * 0.6} y={k.y - r * 0.6} width={r * 1.2} height={r * 1.2} color="#fff" strokeWidth={2.6} />
            {k.urgency === 1 ? (
              <g>
                <circle cx={k.x + r * 0.85} cy={k.y - r * 0.85} r={r * 0.48} fill="#c81e1e" stroke="#fff" strokeWidth={r * 0.1} />
                <text x={k.x + r * 0.85} y={k.y - r * 0.85} fill="#fff" fontSize={r * 0.7} fontWeight={900} textAnchor="middle" dominantBaseline="central">!</text>
              </g>
            ) : null}
          </g>
        );
      })}
    </svg>
    </div>
    </div>

      {tip && !callout ? (
        <div style={{ position: "absolute", left: Math.min(tip.x + 14, Math.max(0, size.w - 230)), top: Math.max(4, tip.y - 54), maxWidth: 220, pointerEvents: "none", zIndex: 5, background: chrome === "glass" ? "rgba(16,20,29,0.86)" : "#171b26", backdropFilter: chrome === "glass" ? "blur(12px)" : undefined, color: "#fff", borderRadius: chrome === "glass" ? 10 : 8, padding: "6px 10px", fontSize: 13, lineHeight: 1.3, boxShadow: "0 0 0 1px rgba(255,255,255,0.15)" }}>
          <div style={{ fontWeight: 700 }}>{tip.title}</div>
          {tip.more ? <div style={{ opacity: 0.8 }}>{tip.more}</div> : null}
        </div>
      ) : null}

      {/* A card pinned to a spot on the plan. It rides the same move as the map, so it never drifts off its pin. */}
      {callout && fit > 0 && !following ? (() => {
        const sx = zoom.x + (left + (callout.x - box.x) * fit) * zoom.z;
        const sy = zoom.y + (top + (callout.y - box.y) * fit) * zoom.z;
        const toLeft = sx > size.w - 340;
        const below = sy < 230;
        return (
          <div style={{ position: "absolute", left: 0, top: 0, zIndex: 6, pointerEvents: "none", transform: `translate(${sx}px, ${sy}px)`, transition: camera.transition }}>
            <div
              style={{ position: "absolute", pointerEvents: "auto", [toLeft ? "right" : "left"]: 26, [below ? "top" : "bottom"]: 18 }}
              onPointerDown={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
            >
              {callout.node}
            </div>
          </div>
        );
      })() : null}

      {/* Zoom buttons. A wheel, a pinch and a drag work too. */}
      {!following ? (
        <div style={{ position: "absolute", right: chrome === "glass" ? 16 : 10, bottom: chrome === "glass" ? 16 : 10, display: "flex", flexDirection: "column", gap: 6 }}>
          {([["+", 1.5], ["−", 1 / 1.5]] as const).map(([label, factor]) => (
            <button key={label} type="button" aria-label={label === "+" ? "Zoom in" : "Zoom out"}
              onClick={(e) => { e.stopPropagation(); zoomAt(factor, size.w / 2, size.h / 2); }}
              style={chrome === "glass"
                ? { width: 40, height: 40, borderRadius: 12, fontSize: 20, fontWeight: 500, lineHeight: 1, background: "rgba(16,20,29,0.72)", backdropFilter: "blur(16px)", color: "#e8ebf2", border: "1px solid rgba(255,255,255,0.09)", boxShadow: "0 8px 32px rgba(0,0,0,0.45)" }
                : { width: 36, height: 36, borderRadius: 8, fontSize: 20, fontWeight: 700, lineHeight: 1, background: theme === "dark" ? "rgba(0,0,0,0.7)" : "#fff", color: theme === "dark" ? "#fff" : "#171b26", border: `1px solid ${theme === "dark" ? "#3a4257" : "#dde2ea"}` }}>
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
