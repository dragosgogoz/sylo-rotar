"use client";

// The one drawing of the site, used by the admin page and the responder page.
// Metres are the drawing's own units (the SVG view box is the site), so
// nothing from the backend needs converting.
//
// Layers, bottom to top: ground, staff lanes, emergency lanes, crowd heat,
// landmarks, crowd dots, warnings, route, teams, cases.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Place, Point, Route, Site, State } from "@/lib/shapes";
import { COLOUR_HEX, KIND, STATUS, TEAM } from "@/components/labels";
import { Glyph, type GlyphName } from "@/components/map/glyphs";
import { MAP_PALETTE, coast, mapLabels, pathOf, placeLabels, pointBack, scaleLength, smoothRoute, soundArc, stageShapes, type MapTheme } from "@/components/map/draw";
import { CrowdCanvas } from "@/components/map/CrowdCanvas";

/** The walkable layer: one character per square. '#' blocked, '.' public, 'e' emergency lane, 's' staff only. */
export type Walkable = { cell: number; cols: number; rows: number; grid: string[] };
/** A Sylo: a tall pole with a light on top, at a fixed spot on the site. */
export type Pole = { id: string; label: string; x: number; y: number };
export type SiteWithGround = Site & { walkable?: Walkable; poles?: Pole[] };

/** Spots along a line, a fixed distance apart, each with the way the line runs there in degrees. */
function chevronsAlong(points: Point[], every: number): { x: number; y: number; angle: number }[] {
  const out: { x: number; y: number; angle: number }[] = [];
  let next = every;
  let walked = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    while (len > 0 && next <= walked + len) {
      const t = (next - walked) / len;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI });
      next += every;
    }
    walked += len;
  }
  return out;
}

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

type Theme = MapTheme;

/** The sign for each kind of place. Music spots and other venues are told apart by name. */
function signOf(p: Place): GlyphName | null {
  if (p.type === "food") return /music spot/i.test(p.name) ? "music" : /food|market|bar/i.test(p.name) ? "food" : "venue";
  if (p.type === "service") return "water";
  if (p.type === "entrance") return "entrance";
  if (p.type === "hub") return "hub";
  if (p.type === "medical") return "medical";
  if (p.type === "security") return "security";
  return null;
}

/** "medic-4" is M4, "security-2" is S2, "steward-1" is ST1: what a dispatcher says on the radio. */
function callsign(id: string, kind: string): string {
  const n = id.replace(/^\D+/, "");
  return `${kind === "medic" ? "M" : kind === "security" ? "S" : "ST"}${n}`;
}

/** How long a mark or the map takes to glide to its new place: a little longer than the second between updates, so it never stops and starts. */
const GLIDE = "1.15s";

const PLACE_WORD: { [type: string]: string } = { food: "Food and drink", service: "Water and toilets", entrance: "Entrance", hub: "Control room", medical: "Medical post", security: "Security post" };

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
  lift = 0,
  cameras,
  onSelectCamera,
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
  /** No longer used: the crowd is drawn from the people on each square, as many dots as the zoom can show. */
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
  hide?: { dots?: boolean; heat?: boolean; poles?: boolean; staff?: boolean; cameras?: boolean; screens?: boolean };
  /** Places whose level comes from a camera now: their colour is kept on the map. */
  cameraPlaces?: string[];
  /** The cameras, drawn where they stand with what they see. `level` is null when no fresh reading is in use. */
  cameras?: { id: string; name: string; places: string[]; level: number | null; busy: boolean }[];
  onSelectCamera?: (id: string) => void;
  /** Lifts the zoom buttons this many pixels, to clear a strip laid over the map's bottom edge. */
  lift?: number;
  /** "glass": the zoom buttons and labels in the look of the control room. */
  chrome?: "plain" | "glass";
  className?: string;
}) {
  const soft = useId().replace(/[^a-zA-Z0-9]/g, "");
  const c = MAP_PALETTE[theme];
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
      const z = Math.min(12, Math.max(1, old.z * factor));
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

  const stages = useMemo(() => stageShapes(site), [site]);
  const sea = useMemo(() => coast(box), [box]);
  const names = useMemo(() => mapLabels(site), [site]);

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

  // Which names to show: more of them as the map comes closer, and never two on top of each other.
  const nameTier = following ? 2 : compact ? (zoom.z < 1.5 ? 0 : zoom.z < 2.5 ? 1 : 2) : zoom.z < 1.5 ? 1 : zoom.z < 2.4 ? 2 : 3;
  // Cheap enough to do on every draw: some eighty names against each other.
  const shownNames = (() => {
    const k = compact ? 1.45 : 1;
    const clear = site.places.filter((p) => signOf(p) || p.type === "stage").map((p) => {
      const m = centre(p);
      return { x: m.x, y: m.y, r: p.type === "stage" ? Math.min(p.width, p.height) / 2 : u * 1.2 * k };
    });
    for (const one of cases) clear.push({ x: one.x, y: one.y, r: u * 2 * k }); // a name never sits under a request
    return placeLabels(names, nameTier, (l) => u * (l.kind === "area" ? 1.8 : 1.3) * k, u * 2.5 * k, clear, compact ? { x0: box.x + u, x1: box.x + box.w - u } : undefined);
  })();

  // Teams that stand on the same spot (two at one post) are set side by side, so no chip hides another.
  const beside = new Map<string, { at: number; of: number }>();
  {
    const spots = new Map<string, string[]>();
    for (const t of state?.teams ?? []) {
      const key = `${Math.round(t.x / 4)},${Math.round(t.y / 4)}`;
      spots.set(key, [...(spots.get(key) ?? []), t.id]);
    }
    for (const ids of spots.values()) ids.forEach((id, i) => beside.set(id, { at: i - (ids.length - 1) / 2, of: ids.length }));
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
      style={{ position: "relative", overflow: "hidden", background: c.outside, userSelect: "none", WebkitUserSelect: "none", touchAction: following || zoom.z === 1 ? "pan-y" : "none" }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={following ? undefined : (e) => { const at = local(e); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, at.x, at.y); }}
    >
    <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", ...camera }}>
    <div style={{ position: "absolute", left: padL, top: padT, right: padR, bottom: padB, transition: "left 320ms ease, right 320ms ease" }}>
    {/* 1. The ground: drawn once. It may reach past its own frame: the land and the sea around the site. */}
    <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} width="100%" height="100%" style={{ ...layer, overflow: "visible" }} aria-hidden>
      <defs>
        {/* Blur, then cut the edge sharp again: the 10 m squares melt into rounded ground. */}
        <filter id={soft} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="7" />
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -11" />
        </filter>
        <filter id={`${soft}heat`} x="-5%" y="-5%" width="110%" height="110%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
        <filter id={`${soft}glow`} x="-20%" y="-200%" width="140%" height="500%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        {/* The survey grid on the land around the site: a line every 100 m, a finer one every 50 m. */}
        <pattern id={`${soft}grid`} width={100} height={100} patternUnits="userSpaceOnUse">
          <path d="M100 0H0V100" fill="none" stroke={c.grid} strokeWidth={1} />
          <path d="M50 0V100M0 50H100" fill="none" stroke={c.grid} strokeWidth={0.45} />
        </pattern>
        <pattern id={`${soft}hatch`} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={7} stroke={c.hatch} strokeWidth={1.2} />
        </pattern>
        {ground ? (
          <>
            <mask id={`${soft}staffmask`} maskUnits="userSpaceOnUse" x={box.x} y={box.y} width={box.w} height={box.h}>
              <path d={ground.staff} fill="#fff" filter={`url(#${soft})`} />
            </mask>
            <mask id={`${soft}lanemask`} maskUnits="userSpaceOnUse" x={box.x} y={box.y} width={box.w} height={box.h}>
              <path d={ground.lane} fill="#fff" filter={`url(#${soft})`} />
            </mask>
          </>
        ) : null}
      </defs>

      {/* The land around the site, and the sea beside it. Only where the screen is wider than the site. */}
      {follow ? null : (
        <g pointerEvents="none">
          <rect x={box.x - 4000} y={box.y - 4000} width={box.w + 8000} height={box.h + 8000} fill={`url(#${soft}grid)`} />
          <path d={sea.sea} fill={c.sea} />
          {sea.waves.map((d, i) => <path key={i} d={d} fill="none" stroke={c.shore} strokeWidth={1} opacity={0.42 - i * 0.13} />)}
          <path d={sea.shore} fill="none" stroke={c.shore} strokeWidth={1.6} />
        </g>
      )}

      {/* Ground */}
      {ground ? (
        <>
          {/* A hairline round the ground, then the ground itself. */}
          <path d={ground.all} fill={c.edge} stroke={c.edge} strokeWidth={compact ? 3 : 5} strokeLinejoin="round" filter={`url(#${soft})`} />
          <path d={ground.all} fill={c.ground} filter={`url(#${soft})`} />
          {hide?.staff ? null : (
            <>
              <path d={ground.staff} fill={c.staff} filter={`url(#${soft})`} />
              <rect x={box.x} y={box.y} width={box.w} height={box.h} fill={`url(#${soft}hatch)`} mask={`url(#${soft}staffmask)`} />
              <path d={ground.lane} fill={c.lane} filter={`url(#${soft})`} opacity={0.1} />
              {/* The lane's own marking: a dashed centre line, drawn only where the lane is. */}
              <g mask={`url(#${soft}lanemask)`} stroke={c.lane} strokeWidth={1.2} strokeDasharray="6 7" strokeLinecap="round" opacity={0.9}>
                {site.paths.filter((path) => path.use === "emergency").map((path, i) => {
                  const a = byId.get(path.from);
                  const b = byId.get(path.to);
                  if (!a || !b) return null;
                  const A = centre(a);
                  const B = centre(b);
                  return <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} />;
                })}
              </g>
            </>
          )}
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
      {(hide?.heat ? [] : state?.crowd ? site.places.filter((one) => cameraPlaces?.includes(one.id)) : site.places).map((p) => {
        const level = state?.level[p.id] ?? 1;
        if (p.type === "arena") {
          return <rect key={p.id} x={p.x} y={p.y} width={p.width} height={p.height} rx={6} fill={c.heat[level]} opacity={state?.crowd ? (level === 1 ? 0 : 0.34) : level === 1 ? 0.7 : 1} style={compact ? undefined : { transition: "fill 1.2s ease" }} />;
        }
        if (level >= 3 && p.type !== "stage" && p.type !== "backstage" && p.type !== "gate") {
          return <rect key={p.id} x={p.x} y={p.y} width={p.width} height={p.height} rx={9} fill={c.heat[level]} opacity={state?.crowd ? 0.34 : 0.75} style={compact ? undefined : { transition: "fill 1.2s ease" }} />;
        }
        return null;
      })}
      </g>
      {/* The sectors of each field: hairlines, so a zone can be named and found. */}
      <g fill="none" stroke={c.edge} strokeWidth={0.8} strokeDasharray="2 5" opacity={0.55}>
        {(follow ? [] : site.places.filter((p) => p.type === "arena")).map((p) => (
          <rect key={p.id} x={p.x + 1} y={p.y + 1} width={p.width - 2} height={p.height - 2} rx={5} />
        ))}
      </g>

      {/* Stages: a block with its back corners cut, a lit front edge, and the sound going out over the field. */}
      {stages.map((s) => (
        <g key={s.id}>
          <path d={soundArc(s, s.span * 0.2)} fill="none" stroke={c.accent} strokeWidth={1.2} opacity={0.2} strokeLinecap="round" />
          <path d={soundArc(s, s.span * 0.4)} fill="none" stroke={c.accent} strokeWidth={1.2} opacity={0.11} strokeLinecap="round" />
          <line x1={s.front[0].x} y1={s.front[0].y} x2={s.front[1].x} y2={s.front[1].y} stroke={c.accent} strokeWidth={9} opacity={0.5} filter={`url(#${soft}glow)`} />
          <path d={s.body} fill={c.stage} stroke={c.stageEdge} strokeWidth={1.2} strokeLinejoin="round" />
          <line x1={s.front[0].x} y1={s.front[0].y} x2={s.front[1].x} y2={s.front[1].y} stroke={c.accent} strokeWidth={2.6} strokeLinecap="round" />
        </g>
      ))}
    </svg>

    {/* 2. The crowd: heat and a label on each crowded patch from far, the people themselves from near. */}
    {state?.crowd && fit > 0 ? (
      <CrowdCanvas crowd={state.crowd} box={box} theme={theme} scale={fit * grow} ox={(left - padL) * grow} oy={(top - padT) * grow}
        zoom={following ? 1 : zoom.z} near={following} heat={!hide?.heat} people={!hide?.dots} teams={state.teams}
        view={following && hold
          ? { x: hold.x - size.w / (fit * grow), y: hold.y - size.w / (fit * grow), w: (2 * size.w) / (fit * grow), h: (2 * size.w) / (fit * grow) }
          : { x: box.x + (-zoom.x / zoom.z - left) / fit, y: box.y + (-zoom.y / zoom.z - top) / fit, w: size.w / (zoom.z * fit), h: size.h / (zoom.z * fit) }} />
    ) : null}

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
      <style>{`
        @keyframes sylo-light { 0% { opacity: 0.95; transform: scale(1); } 45% { opacity: 0; transform: scale(2.6); } 100% { opacity: 0; transform: scale(2.6); } }
        @keyframes sylo-breathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
        .sylo-quiet { opacity: ${zoom.z >= 1.8 || following ? 1 : 0.8}; transition: opacity 180ms ease-out; }
        .sylo-quiet:hover { opacity: 1; }
      `}</style>

      {/* Stage names: set on the stage itself, in spaced capitals. */}
      {site.places.filter((p) => p.type === "stage").map((p) => {
        const m = centre(p);
        const upright = p.height > p.width * 1.5;
        const long = upright ? p.height : p.width;
        const short = upright ? p.width : p.height;
        return (
          <text key={p.id} x={m.x} y={m.y} fill={c.stageInk} fontWeight={600} textAnchor="middle" dominantBaseline="central" pointerEvents="none"
            fontSize={Math.min(15, short * 0.36, (long / p.name.length) * 1.25)} letterSpacing="0.14em"
            style={keepUp(m.x, m.y) ?? (upright ? { transform: `translate(${m.x}px, ${m.y}px) rotate(-90deg) translate(${-m.x}px, ${-m.y}px)` } : undefined)}>
            {p.name.toUpperCase()}
          </text>
        );
      })}

      {/* Place names: the big areas first, the small places as you come closer. None runs into another. */}
      <g pointerEvents="none" style={{ fontVariantNumeric: "tabular-nums" }}>
        {shownNames.map((l) => (
          <text key={l.key} x={l.x} y={l.at} textAnchor="middle" dominantBaseline="central"
            fill={l.kind === "area" ? c.ink : c.label} opacity={l.kind === "area" ? 0.62 : 1}
            fontSize={l.size} fontWeight={l.kind === "area" ? 600 : 500} letterSpacing={l.kind === "area" ? "0.2em" : "0.08em"}
            stroke={c.plate} strokeWidth={l.size * 0.22} strokeOpacity={l.kind === "area" ? 0.35 : 0.8} paintOrder="stroke" strokeLinejoin="round"
            style={keepUp(l.x, l.at)}>
            {l.text.toUpperCase()}
          </text>
        ))}
      </g>

      {/* Places: one family of signs. Posts and entrances stand on a plate; food, water and music are quiet. */}
      {site.places.map((p) => {
        const sign = signOf(p);
        if (!sign) return null;
        const m = centre(p);
        const post = p.type === "medical" || p.type === "security";
        const plate = post || p.type === "entrance" || p.type === "hub";
        if (compact && !plate && !following) return null;
        const r = u * (p.type === "entrance" ? 1.35 : post ? 1.1 : 1) * (compact ? 1.35 : 1);
        const ink = p.type === "medical" ? c.team.medic : p.type === "security" ? c.team.security : p.type === "hub" ? c.accent : p.type === "entrance" ? c.ink : c.sign;
        return (
          <g key={p.id} className={plate ? undefined : "sylo-quiet"} style={keepUp(m.x, m.y)} {...hint(p.name, PLACE_WORD[p.type])}>
            {plate ? (
              <rect x={m.x - r} y={m.y - r} width={r * 2} height={r * 2} rx={post ? r : r * 0.38} fill={c.plate} stroke={ink} strokeWidth={r * 0.13} opacity={post ? 0.92 : 1} />
            ) : (
              <circle cx={m.x} cy={m.y} r={r} fill="transparent" />
            )}
            <Glyph name={sign} x={m.x} y={m.y} size={r * (plate ? 1.25 : 1.9)} colour={ink} weight={2.2} />
          </g>
        );
      })}

      {/* Cameras: where each one stands, what it sees, and the level it last read. */}
      {(hide?.cameras ? [] : cameras ?? []).map((cam) => {
        const seen = cam.places.map((id) => byId.get(id)).filter((p): p is Place => Boolean(p));
        if (seen.length === 0) return null;
        const x1 = Math.min(...seen.map((p) => p.x));
        const y1 = Math.min(...seen.map((p) => p.y));
        const x2 = Math.max(...seen.map((p) => p.x + p.width));
        const y2 = Math.max(...seen.map((p) => p.y + p.height));
        // The camera stands just outside the far side of what it watches, looking across it.
        const cx = (x1 + x2) / 2;
        const cy = y1 - 14;
        const r = u * 0.95 * big;
        const live = cam.level !== null;
        const tone = live ? c.heat[cam.level as number] : "#aab3c5";
        return (
          <g key={cam.id}>
            <path d={`M${cx},${cy}L${x1},${y2}L${x2},${y2}Z`} fill={tone} opacity={live ? 0.16 : 0.07} style={{ transition: "fill 1.2s ease, opacity 1.2s ease", pointerEvents: "none" }} />
            <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} rx={6} fill="none" stroke={tone} strokeWidth={u * 0.09} strokeDasharray={`${u * 0.5} ${u * 0.4}`} opacity={0.8} style={{ pointerEvents: "none" }} />
            <g style={{ ...keepUp(cx, cy), cursor: onSelectCamera ? "pointer" : undefined }}
              onClick={onSelectCamera ? (e) => { if (!dragged.current && !onPickPoint) { e.stopPropagation(); onSelectCamera(cam.id); } } : undefined}
              {...hint(cam.name, live ? `Sylo estimate: level ${cam.level}` : cam.busy ? "Reading a frame" : "Not reading now")}>
              <circle cx={cx} cy={cy} r={r} fill="#0b0e14" stroke={tone} strokeWidth={r * 0.16} />
              <Glyph name="camera" x={cx} y={cy} size={r * 1.25} colour={live ? "#ffffff" : "#aab3c5"} weight={2.2} />
              {cam.busy ? <circle cx={cx} cy={cy} r={r * 1.35} fill="none" stroke={tone} strokeWidth={r * 0.1} className="sylo-edge" opacity={0.7} /> : null}
            </g>
          </g>
        );
      })}

      {/* Crowd warnings: the place outlined exactly, with one small badge on its corner. */}
      {state?.warnings.map((w) => {
        const p = byId.get(w.place);
        if (!p) return null;
        const pad = u * 0.5;
        const r = u * 0.85 * big;
        const bx = p.x + p.width + pad;
        const by = p.y - pad;
        return (
          <g key={w.place} pointerEvents="none">
            <rect x={p.x - pad} y={p.y - pad} width={p.width + pad * 2} height={p.height + pad * 2} rx={u * 0.9} fill={c.danger} fillOpacity={0.06}
              stroke={c.danger} strokeWidth={u * 0.16} style={{ animation: "sylo-breathe 2.4s ease-in-out infinite" }} />
            <g style={keepUp(bx, by)}>
              <circle cx={bx} cy={by} r={r} fill={c.danger} stroke={c.plate} strokeWidth={r * 0.16} />
              <Glyph name="crowd" x={bx} y={by} size={r * 1.3} colour="#fff" weight={2.2} />
            </g>
            {/* At the top level the place is closed to routes: say so, under the place. */}
            {w.level >= 5 && !compact ? (() => {
              const words = "Too packed to pass · teams are sent around";
              const fs = u * 0.82 * big;
              const lw = fs * 0.54 * words.length + fs * 1.6;
              const lh = fs * 2;
              const lx = p.x + p.width / 2;
              const ly = p.y + p.height + pad + lh * 0.75;
              return (
                <g style={keepUp(lx, ly)}>
                  <rect x={lx - lw / 2} y={ly - lh / 2} width={lw} height={lh} rx={lh / 2} fill={c.plate} stroke={c.danger} strokeWidth={lh * 0.06} />
                  <text x={lx} y={ly} fill={c.danger} fontSize={fs} fontWeight={600} textAnchor="middle" dominantBaseline="central">{words}</text>
                </g>
              );
            })() : null}
          </g>
        );
      })}

      {/* "Too tight" reports: one count per place */}
      {[...tight.entries()].map(([place, count]) => {
        const p = byId.get(place);
        if (!p) return null;
        const m = centre(p);
        const h = u * 1.7 * big;
        const w = h * 1.9;
        const many = count >= 3;
        return (
          <g key={place} style={keepUp(m.x, m.y)} {...hint(p.name, `${count} "too tight" report${count === 1 ? "" : "s"}`)}>
            <rect x={m.x - w / 2} y={m.y - h / 2} width={w} height={h} rx={h / 2} fill={many ? c.danger : c.plate} stroke={many ? c.plate : c.danger} strokeWidth={h * 0.08} />
            <Glyph name="crowd" x={m.x - w * 0.2} y={m.y} size={h * 0.62} colour={many ? "#fff" : c.danger} weight={2.2} />
            <text x={m.x + w * 0.2} y={m.y} fill={many ? "#fff" : c.danger} fontSize={h * 0.56} fontWeight={700} textAnchor="middle" dominantBaseline="central" style={{ fontVariantNumeric: "tabular-nums" }}>
              {count > 99 ? "99+" : count}
            </text>
          </g>
        );
      })}

      {/* The route: one confident line. Small lights run along it towards the person. */}
      {allRoutes.filter((r) => r.points.length > 1).map((r) => {
        const line = smoothRoute(r.points);
        const d = pathOf(line);
        const wide = u * (compact ? 1.05 : 0.6);
        const gate = r.metres_in > 0 ? pointBack(line, r.metres_in) : null;
        return (
          <g key={r.case} pointerEvents="none" fill="none" strokeLinejoin="round" strokeLinecap="round">
            <path d={d} stroke={c.plate} strokeWidth={wide * 2} opacity={0.85} />
            <path d={d} stroke={routeHex(r)} strokeWidth={wide} />
            <path d={d} stroke="#fff" strokeWidth={wide * 0.42} strokeDasharray={`${wide * 0.9} ${wide * 5.5}`} opacity={0.9}>
              <animate attributeName="stroke-dashoffset" from={wide * 6.4} to="0" dur="0.8s" repeatCount="indefinite" />
            </path>
            {/* On a phone: small chevrons along the line, so the direction reads at a glance. */}
            {compact ? chevronsAlong(line, wide * 9).map((v, i) => (
              <path key={i} d={`M${-wide * 0.5},${-wide * 0.62} L${wide * 0.34},0 L${-wide * 0.5},${wide * 0.62}`} stroke="#ffffff" strokeWidth={wide * 0.34} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={0.95}
                transform={`translate(${v.x} ${v.y}) rotate(${v.angle})`} />
            )) : null}
            {/* Where the team goes into the crowd: a bar across the line. */}
            {gate ? (
              <g transform={`translate(${gate.x} ${gate.y}) rotate(${gate.angle})`}>
                <line x1={0} y1={-wide * 2.1} x2={0} y2={wide * 2.1} stroke={c.plate} strokeWidth={wide * 1.5} />
                <line x1={0} y1={-wide * 2.1} x2={0} y2={wide * 2.1} stroke={routeHex(r)} strokeWidth={wide * 0.7} />
              </g>
            ) : null}
          </g>
        );
      })}

      {/* Sylo poles: fine rings. Along a team's way they light up one after another, towards the person. */}
      {(hide?.poles ? [] : site.poles ?? []).map((pole) => {
        const on = lit.get(pole.id);
        const r = u * (on ? 0.6 * big : compact ? 0.34 : 0.24);
        return (
          <g key={pole.id} {...hint(`Sylo ${pole.label}`, on ? "Lit: on a team's way" : "Light pole")}>
            {on ? (
              <circle cx={pole.x} cy={pole.y} r={r} fill={on.hex}
                style={{ transformBox: "fill-box", transformOrigin: "center", animation: `sylo-light ${LIGHT_ROUND}s linear infinite`, animationDelay: `${-(on.toEnd / LIGHT_SPEED) % LIGHT_ROUND}s` }} />
            ) : (
              <circle cx={pole.x} cy={pole.y} r={u * 0.7} fill="transparent" />
            )}
            <circle cx={pole.x} cy={pole.y} r={r} fill={on ? on.hex : c.plate} stroke={on ? "#fff" : c.sign} strokeWidth={r * (on ? 0.3 : 0.42)} opacity={on ? 1 : 0.8} />
          </g>
        );
      })}

      {/* Public screens: quiet marks; one that shows a message is lit in the message's colour. Not on phones. */}
      {(hide?.screens || compact ? [] : site.screens ?? []).map((screen) => {
        const now = state?.screens?.find((one) => one.id === screen.id);
        const lit = now && now.tone !== "none" ? (now.tone === "medical" ? "#f25146" : "#ffb020") : null;
        const r = u * (lit ? 0.95 : 0.6);
        return (
          <g key={screen.id} style={keepUp(screen.x, screen.y)} {...hint(`Screen · ${screen.label}`, lit && now ? now.message : "Showing festival content")}>
            <circle cx={screen.x} cy={screen.y} r={u * 0.9} fill="transparent" />
            {lit ? <circle cx={screen.x} cy={screen.y} r={r * 1.5} fill={lit} opacity={0.22} className="sylo-edge" /> : null}
            <rect x={screen.x - r} y={screen.y - r * 0.72} width={r * 2} height={r * 1.44} rx={r * 0.22} fill={lit ?? c.plate} stroke={lit ? "#fff" : c.sign} strokeWidth={r * 0.16} opacity={lit ? 1 : 0.85} />
            <Glyph name="screen" x={screen.x} y={screen.y} size={r * 1.15} colour={lit ? "#0b0e14" : c.sign} weight={2.2} />
          </g>
        );
      })}

      {/* A chosen spot: a fine cross-hair. */}
      {marker ? (
        <g pointerEvents="none" stroke={c.accent} strokeLinecap="round" fill="none">
          <circle cx={marker.x} cy={marker.y} r={u * 2.2 * big} strokeWidth={u * 0.22 * big} />
          {[0, 90, 180, 270].map((a) => (
            <line key={a} x1={marker.x} y1={marker.y - u * 1.6 * big} x2={marker.x} y2={marker.y - u * 2.9 * big} strokeWidth={u * 0.22 * big} transform={`rotate(${a} ${marker.x} ${marker.y})`} />
          ))}
          <circle cx={marker.x} cy={marker.y} r={u * 0.7 * big} fill={c.accent} stroke="#fff" strokeWidth={u * 0.22 * big} />
        </g>
      ) : null}

      {/* Teams: a chip with the team's callsign. The ring round it says what the team is doing. */}
      {[...(state?.teams ?? [])].sort((a, b) => Number(a.id === focusTeam) - Number(b.id === focusTeam)).map((t) => {
        const kind = TEAM[t.kind];
        const free = t.status === "free";
        const job = t.case ? state?.cases.find((k) => k.id === t.case) : undefined;
        const there = job?.status === "with_person";
        const mine = focusTeam === t.id;
        const sign = callsign(t.id, t.kind);
        const h = u * 2.1 * big * (mine ? 1.12 : 1);
        const w = h * (sign.length <= 2 ? 1.5 : sign.length === 3 ? 1.9 : 2.3);
        const r = h / 2;
        const post = byId.get(t.place)?.name;
        // Where the chip stands: beside the others at the same spot, and on a phone never over the map's side.
        const row = beside.get(t.id) ?? { at: 0, of: 1 };
        const pitch = w + h * 0.12;
        const half = (row.of * pitch) / 2;
        const mid = compact && !following ? Math.min(Math.max(t.x, box.x + half), box.x + box.w - half) : t.x;
        const tx = mine && following ? t.x : mid + row.at * pitch;
        // Which way the team is going: towards the next stretch of its route.
        const way = !free && !there ? allRoutes.find((one) => one.team === t.id) : undefined;
        let going: number | null = null;
        if (way && way.points.length > 1) {
          let near = 0;
          let best = Infinity;
          way.points.forEach((pt, i) => { const dd = Math.hypot(pt.x - t.x, pt.y - t.y); if (dd < best) { best = dd; near = i; } });
          const ahead = way.points[Math.min(way.points.length - 1, near + 3)];
          if (Math.hypot(ahead.x - t.x, ahead.y - t.y) > 1) going = (Math.atan2(ahead.y - t.y, ahead.x - t.x) * 180) / Math.PI;
        }
        const ring = job ? COLOUR_HEX[job.colour] : c.ink;
        return (
          // The team glides to its new position instead of jumping there each second.
          <g key={t.id} style={{ transform: `translate(${tx}px, ${t.y}px)`, transition: `transform ${GLIDE} linear`, cursor: onSelectTeam ? "pointer" : undefined }}
            onClick={onSelectTeam ? (e) => { if (!dragged.current && !onPickPoint) { e.stopPropagation(); onSelectTeam(t.id); } } : undefined}
            {...hint(mine ? `${t.name} (you)` : t.name, `${kind.label} · ${free ? "free" : there ? `with the person, case ${t.case}` : `on the way, case ${t.case}`}${post ? ` · post: ${post}` : ""}`)}>
            {mine && following ? (
              // You, as an arrow that points the way you are really moving. At a corner the arrow turns first,
              // then the map swings round under it.
              <>
                {/* You: the same callsign chip as on the control room's map, inside a fine ring, with a
                    slim arrow ahead of it that points the way you are really moving. At a corner the arrow
                    turns first, then the map swings round under it. */}
                <circle r={h * 1.55} fill={kind.hex} opacity={0.13} />
                <circle r={h * 1.55} fill="none" stroke={ring === c.ink ? kind.hex : ring} strokeWidth={h * 0.07} opacity={0.9} />
                <g style={{ transform: `rotate(${heading ?? -turn}deg)`, transition: "transform 0.5s ease-out" }}>
                  <path d={`M0,${-h * 2.5} L${h * 0.62},${-h * 1.62} L0,${-h * 1.86} L${-h * 0.62},${-h * 1.62} Z`} fill="#fff" stroke={c.plate} strokeWidth={h * 0.09} strokeLinejoin="round" />
                </g>
                <g style={{ transform: `rotate(${-turn}deg)`, transition: `transform ${GLIDE} linear` }}>
                  <rect x={-w / 2} y={-r} width={w} height={h} rx={r} fill={kind.hex} stroke={c.plate} strokeWidth={h * 0.07} />
                  <rect x={-w / 2} y={-r} width={w} height={h} rx={r} fill="none" stroke="#fff" strokeOpacity={0.28} strokeWidth={h * 0.035} />
                  <text x={0} y={h * 0.03} fill="#fff" fontSize={h * 0.56} fontWeight={700} letterSpacing="0.03em" textAnchor="middle" dominantBaseline="central" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {sign}
                  </text>
                </g>
              </>
            ) : (
              <>
                {going !== null && !following ? (
                  <path d={`M${w / 2 + h * 0.62},0 L${w / 2 + h * 0.2},${-h * 0.3} L${w / 2 + h * 0.2},${h * 0.3} Z`} fill={ring} stroke={c.plate} strokeWidth={h * 0.06} strokeLinejoin="round"
                    transform={`rotate(${going})`} />
                ) : null}
                <g style={following ? { transform: `rotate(${-turn}deg)`, transition: `transform ${GLIDE} linear` } : undefined}>
                  {mine ? <rect x={-w / 2 - h * 0.42} y={-h * 0.92} width={w + h * 0.84} height={h * 1.84} rx={h * 0.92} fill="none" stroke={c.accent} strokeWidth={h * 0.1} /> : null}
                  {free ? null : (
                    <rect x={-w / 2 - h * 0.2} y={-h * 0.7} width={w + h * 0.4} height={h * 1.4} rx={h * 0.7} fill="none" stroke={ring} strokeWidth={h * 0.11}
                      strokeDasharray={there ? undefined : `${h * 0.34} ${h * 0.26}`}>
                      {there ? null : <animate attributeName="stroke-dashoffset" from={h * 0.6} to="0" dur="0.9s" repeatCount="indefinite" />}
                    </rect>
                  )}
                  <rect x={-w / 2} y={-r} width={w} height={h} rx={r} fill={kind.hex} stroke={c.plate} strokeWidth={h * 0.07} />
                  <rect x={-w / 2} y={-r} width={w} height={h} rx={r} fill="none" stroke="#fff" strokeOpacity={0.28} strokeWidth={h * 0.035} />
                  <text x={0} y={h * 0.03} fill="#fff" fontSize={h * 0.56} fontWeight={700} letterSpacing="0.03em" textAnchor="middle" dominantBaseline="central" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {sign}
                  </text>
                </g>
              </>
            )}
          </g>
        );
      })}

      {/* Requests: the largest mark on the map, in the case's colour, with what it is inside.
          Two fine rings breathe out slowly; it is not a strobe. */}
      {cases.map((k) => {
        const hex = COLOUR_HEX[k.colour];
        const r = u * 1.55 * big;
        const picked = selectedCase === k.id;
        const KindIcon = KIND[k.kind].Icon;
        const b = r * 1.75; // the brackets of the chosen request
        const arm = r * 0.55;
        return (
          <g key={k.id} onClick={onSelectCase ? () => { if (!dragged.current) onSelectCase(k.id); } : undefined} style={{ cursor: onSelectCase ? "pointer" : "default", ...keepUp(k.x, k.y) }}
            {...hint(KIND[k.kind].short, `${byId.get(k.place)?.name ?? k.place} · ${STATUS[k.status]}${k.team ? ` · ${state?.teams.find((t) => t.id === k.team)?.name ?? k.team}` : ""}`)}>
            {k.status !== "with_person"
              ? [0, 1.1].map((delay) => (
                  <circle key={delay} cx={k.x} cy={k.y} r={r} fill={hex} fillOpacity={0.12} stroke={hex} strokeWidth={r * 0.1} opacity={0}>
                    <animate attributeName="r" values={`${r};${r * 3.4}`} dur="2.2s" begin={`${delay}s`} repeatCount="indefinite" />
                    <animate attributeName="opacity" values="0.9;0" dur="2.2s" begin={`${delay}s`} repeatCount="indefinite" />
                  </circle>
                ))
              : null}
            {k.urgency === 1 ? (
              // Critical: a second, red ring with four ticks, like a target.
              <g stroke={c.danger} strokeWidth={r * 0.13} fill="none" strokeLinecap="round">
                <circle cx={k.x} cy={k.y} r={r * 1.38} />
                {[0, 90, 180, 270].map((a) => (
                  <line key={a} x1={k.x} y1={k.y - r * 1.38} x2={k.x} y2={k.y - r * 1.75} transform={`rotate(${a} ${k.x} ${k.y})`} />
                ))}
              </g>
            ) : null}
            {picked ? (
              <path fill="none" stroke={c.ink} strokeWidth={r * 0.14} strokeLinecap="round" strokeLinejoin="round"
                d={[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => `M${k.x + sx * b},${k.y + sy * (b - arm)}L${k.x + sx * b},${k.y + sy * b}L${k.x + sx * (b - arm)},${k.y + sy * b}`).join("")} />
            ) : null}
            <circle cx={k.x} cy={k.y} r={r * 1.12} fill={c.plate} />
            <circle cx={k.x} cy={k.y} r={r} fill={hex} stroke="#fff" strokeWidth={r * 0.13} />
            <KindIcon x={k.x - r * 0.6} y={k.y - r * 0.6} width={r * 1.2} height={r * 1.2} color="#fff" strokeWidth={2.2} />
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

      {/* North, and a scale that follows the zoom. Only on the control room's map. */}
      {chrome === "glass" && !following && fit > 0 ? (() => {
        const bar = scaleLength(1 / (fit * zoom.z));
        return (
          <div style={{ position: "absolute", right: 72, bottom: 18, display: "flex", alignItems: "flex-end", gap: 14, pointerEvents: "none", color: c.label, fontSize: 11, letterSpacing: "0.08em", fontVariantNumeric: "tabular-nums" }}>
            <div style={{ textAlign: "center" }}>
              <div style={{ marginBottom: 3 }}>{bar.metres} M</div>
              <div style={{ width: bar.pixels, height: 5, borderLeft: `1px solid ${c.label}`, borderRight: `1px solid ${c.label}`, borderBottom: `1px solid ${c.label}`, transition: "width 160ms ease-out" }} />
            </div>
            <svg width={16} height={26} viewBox="0 0 16 26" aria-label="North is up">
              <path d="M8 1.500L13.500 15H8z" fill={c.label} />
              <path d="M8 1.500L2.500 15H8z" fill="none" stroke={c.label} strokeWidth={1} strokeLinejoin="round" />
              <text x={8} y={25} fill={c.label} fontSize={8.500} fontWeight={600} textAnchor="middle">N</text>
            </svg>
          </div>
        );
      })() : null}

      {/* Zoom buttons. A wheel, a pinch and a drag work too. */}
      {!following ? (
        <div style={{ position: "absolute", right: chrome === "glass" ? 16 : 10, bottom: (chrome === "glass" ? 16 : 10) + lift, display: "flex", flexDirection: "column", gap: 6, transition: "bottom 240ms ease" }}>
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
