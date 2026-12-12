// The map's look in one place: its colours, and the small pieces of geometry
// the drawing needs (a smooth route, where a label may stand, the shape of a
// stage). Nothing here knows about React.

import type { Place, Point, Site, TeamKind } from "@/lib/shapes";

export type MapTheme = "light" | "dark";

export type MapPalette = {
  /** What lies behind everything. */
  outside: string;
  /** The fine survey grid on the land around the site, and the sea beside it. */
  grid: string;
  sea: string;
  shore: string;
  /** Ground the public walks on, and the hairline round it. */
  ground: string;
  edge: string;
  /** Staff-only ground and the hatch drawn over it. */
  staff: string;
  hatch: string;
  /** Emergency lanes. */
  lane: string;
  stage: string;
  stageEdge: string;
  stageInk: string;
  ink: string;
  /** Place names. */
  label: string;
  /** Quiet signs: food, water, music spots. */
  sign: string;
  /** The one accent: the Sylo orange. Stage fronts, "you", the chosen spot. */
  accent: string;
  /** The ground a mark stands on, so it reads over the crowd. */
  plate: string;
  dot: string;
  heat: string[];
  team: { [K in TeamKind]: string };
  danger: string;
};

export const MAP_PALETTE: { [T in MapTheme]: MapPalette } = {
  light: {
    outside: "#e6e9ef",
    grid: "rgba(40,60,100,0.07)",
    sea: "#cfe0ee",
    shore: "rgba(40,90,140,0.35)",
    ground: "#fbfaf6",
    edge: "#b9c1cf",
    staff: "#dfe5ef",
    hatch: "#b4c0d6",
    lane: "#d98a1f",
    stage: "#1f2430",
    stageEdge: "#1f2430",
    stageInk: "#ffffff",
    ink: "#171b26",
    label: "#56617a",
    sign: "#6b7690",
    accent: "#e8430f",
    plate: "#ffffff",
    dot: "rgba(23,27,38,0.55)",
    heat: ["", "#cfe8c9", "#fde272", "#fda94f", "#f4622a", "#c81e1e"],
    team: { medic: "#d92d20", security: "#1d4ed8", steward: "#0f766e" },
    danger: "#c81e1e",
  },
  dark: {
    outside: "#070a10",
    grid: "rgba(150,175,220,0.055)",
    sea: "#0a1a2b",
    shore: "rgba(120,175,230,0.28)",
    ground: "#1b2230",
    edge: "#465370",
    staff: "#131a27",
    hatch: "#33425f",
    lane: "#d9962f",
    stage: "#0c111b",
    stageEdge: "#6a7690",
    stageInk: "#eef1f6",
    ink: "#e8ebf2",
    label: "#9aa6bd",
    sign: "#a3afc6",
    accent: "#ff5a1f",
    plate: "#0c111b",
    dot: "rgba(232,235,242,0.7)",
    heat: ["", "#22402e", "#8a7a2a", "#b0642a", "#c9481f", "#e02424"],
    team: { medic: "#f25146", security: "#5b86ff", steward: "#22b8a6" },
    danger: "#ef4444",
  },
};

export const centreOf = (p: Place): Point => ({ x: p.x + p.width / 2, y: p.y + p.height / 2 });

// --- The route ---------------------------------------------------------------

/** The grid search walks in eight directions, so its line is full of small kinks. This rounds them off. */
export function smoothRoute(points: Point[]): Point[] {
  if (points.length < 3) return points;
  // 1. Drop the points that lie on a straight run.
  let line: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = line[line.length - 1];
    const b = points[i];
    const c = points[i + 1];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) > 0.01) line.push(b);
  }
  line.push(points[points.length - 1]);
  // 2. Cut each corner twice. The two ends stay where they are.
  for (let round = 0; round < 2; round++) {
    if (line.length < 3) break;
    const next: Point[] = [line[0]];
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      if (i > 0) next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      if (i < line.length - 2) next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(line[line.length - 1]);
    line = next;
  }
  return line;
}

export function pathOf(points: Point[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("");
}

/** The point this many metres before the end of a line, and which way the line runs there (degrees). */
export function pointBack(points: Point[], metres: number): { x: number; y: number; angle: number } | null {
  if (points.length < 2) return null;
  let left = metres;
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1];
    const b = points[i];
    const leg = Math.hypot(b.x - a.x, b.y - a.y);
    if (leg >= left && leg > 0) {
      const t = left / leg;
      return { x: b.x + (a.x - b.x) * t, y: b.y + (a.y - b.y) * t, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
    }
    left -= leg;
  }
  return null;
}

// --- Stages --------------------------------------------------------------------

export type StageShape = {
  id: string;
  /** The body: a block with its two back corners cut. */
  body: string;
  /** The front edge, which faces the field. */
  front: [Point, Point];
  /** The middle of the front edge, and the way it faces (unit vector). */
  mid: Point;
  face: Point;
  /** How long the front edge is. */
  span: number;
};

/** Each stage as a shape that shows where its front is: the side that faces its nearest field. */
export function stageShapes(site: Site): StageShape[] {
  const fields = site.places.filter((p) => p.type === "arena");
  return site.places.filter((p) => p.type === "stage").map((p) => {
    const m = centreOf(p);
    let near: Point | null = null;
    let best = Infinity;
    for (const f of fields) {
      const c = centreOf(f);
      const d = Math.hypot(c.x - m.x, c.y - m.y);
      if (d < best) { best = d; near = c; }
    }
    const dx = near ? near.x - m.x : 0;
    const dy = near ? near.y - m.y : -1;
    // Which side faces the field. The gap to the field is measured from the stage's own edge, not its centre.
    const gapX = Math.abs(dx) - p.width / 2;
    const gapY = Math.abs(dy) - p.height / 2;
    const side = gapX > gapY ? (dx > 0 ? "right" : "left") : dy > 0 ? "bottom" : "top";
    const x0 = p.x, y0 = p.y, x1 = p.x + p.width, y1 = p.y + p.height;
    const cut = Math.min(p.width, p.height) * 0.34;
    let body: string;
    let front: [Point, Point];
    let face: Point;
    if (side === "top") {
      body = `M${x0},${y0}L${x1},${y0}L${x1},${y1 - cut}L${x1 - cut},${y1}L${x0 + cut},${y1}L${x0},${y1 - cut}Z`;
      front = [{ x: x0, y: y0 }, { x: x1, y: y0 }];
      face = { x: 0, y: -1 };
    } else if (side === "bottom") {
      body = `M${x0},${y1}L${x1},${y1}L${x1},${y0 + cut}L${x1 - cut},${y0}L${x0 + cut},${y0}L${x0},${y0 + cut}Z`;
      front = [{ x: x0, y: y1 }, { x: x1, y: y1 }];
      face = { x: 0, y: 1 };
    } else if (side === "left") {
      body = `M${x0},${y0}L${x0},${y1}L${x1 - cut},${y1}L${x1},${y1 - cut}L${x1},${y0 + cut}L${x1 - cut},${y0}Z`;
      front = [{ x: x0, y: y0 }, { x: x0, y: y1 }];
      face = { x: -1, y: 0 };
    } else {
      body = `M${x1},${y0}L${x1},${y1}L${x0 + cut},${y1}L${x0},${y1 - cut}L${x0},${y0 + cut}L${x0 + cut},${y0}Z`;
      front = [{ x: x1, y: y0 }, { x: x1, y: y1 }];
      face = { x: 1, y: 0 };
    }
    const mid = { x: (front[0].x + front[1].x) / 2, y: (front[0].y + front[1].y) / 2 };
    return { id: p.id, body, front, mid, face, span: Math.hypot(front[1].x - front[0].x, front[1].y - front[0].y) };
  });
}

/** A faint arc in front of a stage: the way the sound goes. */
export function soundArc(s: StageShape, radius: number): string {
  const half = (38 * Math.PI) / 180;
  const base = Math.atan2(s.face.y, s.face.x);
  // The arcs fan out from a point behind the front edge, so they are wide where they cross it.
  const cx = s.mid.x - s.face.x * s.span * 0.35;
  const cy = s.mid.y - s.face.y * s.span * 0.35;
  const r = radius + s.span * 0.35;
  const a = { x: cx + Math.cos(base - half) * r, y: cy + Math.sin(base - half) * r };
  const b = { x: cx + Math.cos(base + half) * r, y: cy + Math.sin(base + half) * r };
  return `M${a.x.toFixed(1)},${a.y.toFixed(1)}A${r.toFixed(1)},${r.toFixed(1)} 0 0 1 ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
}

// --- Names ---------------------------------------------------------------------

export type MapLabel = {
  key: string;
  text: string;
  x: number;
  y: number;
  /** 0: always. 1: from a little zoom. 2: closer. 3: closest. */
  tier: 0 | 1 | 2 | 3;
  /** "area": a field or a large area, set wide and faint. "place": a normal name. */
  kind: "area" | "place";
  /** Metres to drop the name below its spot, in units of the map's size number, so it clears the sign there. */
  drop: number;
};

/** Every name the map may show, most important first. Which ones appear is decided at draw time. */
export function mapLabels(site: Site): MapLabel[] {
  const out: MapLabel[] = [];
  // Fields: one name for the whole field in front of a stage, from the zones that make it up.
  const groups = new Map<string, Place[]>();
  for (const p of site.places) {
    if (p.type !== "arena") continue;
    const key = p.id.includes("-arena") ? p.id.slice(0, p.id.indexOf("-arena")) : p.id;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  for (const [key, zones] of groups) {
    const x0 = Math.min(...zones.map((z) => z.x));
    const y0 = Math.min(...zones.map((z) => z.y));
    const x1 = Math.max(...zones.map((z) => z.x + z.width));
    const y1 = Math.max(...zones.map((z) => z.y + z.height));
    const first = zones[0].name;
    const cutAt = first.indexOf(" Field");
    const name = zones.length > 1 && cutAt > 0 ? first.slice(0, cutAt + 6) : first;
    out.push({ key: `field-${key}`, text: name, x: (x0 + x1) / 2, y: (y0 + y1) / 2, tier: 0, kind: "area", drop: 0 });
    if (zones.length > 1) {
      for (const z of zones) {
        const m = centreOf(z);
        const short = z.name.startsWith(name) ? z.name.slice(name.length).trim() : z.name;
        if (short) out.push({ key: z.id, text: short, x: m.x, y: m.y, tier: 3, kind: "place", drop: 0 });
      }
    }
  }
  const rest = site.places.filter((p) => p.type !== "arena" && p.type !== "stage");
  const tierOf = (p: Place): 0 | 1 | 2 | 3 => {
    if (p.type === "entrance") return 0;
    if (p.type === "hub") return 1;
    if (p.type === "gate" || p.type === "backstage") return 3;
    if (p.type === "medical" || p.type === "security") return 2;
    return p.width * p.height >= 5500 ? 1 : 2;
  };
  for (const p of [...rest].sort((a, b) => tierOf(a) - tierOf(b) || b.width * b.height - a.width * a.height)) {
    const m = centreOf(p);
    out.push({ key: p.id, text: p.name, x: m.x, y: m.y, tier: tierOf(p), kind: "place", drop: p.type === "gate" || p.type === "backstage" ? 0 : 1 });
  }
  return out.sort((a, b) => a.tier - b.tier);
}

/**
 * The names that fit: in order of importance, a name is shown only if it does
 * not run into one already placed, or into one of the spots to keep clear.
 */
export function placeLabels(
  labels: MapLabel[],
  maxTier: number,
  size: (l: MapLabel) => number,
  dropBy: number,
  keepClear: { x: number; y: number; r: number }[],
  /** Keep every name between these two sides, by sliding it inwards. For small maps that cut what hangs over. */
  within?: { x0: number; x1: number },
): (MapLabel & { size: number; at: number })[] {
  const taken: { x0: number; y0: number; x1: number; y1: number }[] = keepClear.map((k) => ({ x0: k.x - k.r, y0: k.y - k.r, x1: k.x + k.r, y1: k.y + k.r }));
  const shown: (MapLabel & { size: number; at: number })[] = [];
  for (const l of labels) {
    if (l.tier > maxTier) continue;
    const at = l.y + l.drop * dropBy;
    // A field's name may shrink a little to fit; any other name is shown at its size or not at all.
    for (const shrink of l.kind === "area" ? [1, 0.84, 0.7] : [1]) {
      const s = size(l) * shrink;
      const w = l.text.length * s * (l.kind === "area" ? 0.82 : 0.68);
      const x = within ? Math.min(Math.max(l.x, within.x0 + w / 2), Math.max(within.x0 + w / 2, within.x1 - w / 2)) : l.x;
      const box = { x0: x - w / 2, y0: at - s * 0.75, x1: x + w / 2, y1: at + s * 0.75 };
      if (taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0)) continue;
      taken.push(box);
      shown.push({ ...l, x, size: s, at });
      break;
    }
  }
  return shown;
}

// --- The land around the site ----------------------------------------------------

/** The sea beside the site: east and south-east of the fence, as on the festival's own map. Never over the ground. */
export function coast(box: { x: number; y: number; w: number; h: number }): { sea: string; shore: string; waves: string[] } {
  const x = box.x + box.w;
  const y = box.y;
  const h = box.h;
  const far = 6000;
  const line = (off: number) =>
    `M${x + 250 + off},${y - far}` +
    `C${x + 230 + off},${y - 400} ${x + 190 + off},${y + h * 0.1} ${x + 150 + off},${y + h * 0.42}` +
    `S${x + 70 + off},${y + h * 0.86} ${x + 55 + off},${y + h + 45 + off * 0.4}` +
    `S${x - 260 + off},${y + h + 190 + off} ${x - 520 + off},${y + h + far}`;
  const shore = line(0);
  return {
    shore,
    sea: `${shore}L${x + far},${y + h + far}L${x + far},${y - far}Z`,
    waves: [26, 60, 104].map(line),
  };
}

/** A round length for the scale bar: the largest that is not wider than the room given. */
export function scaleLength(metresPerPixel: number, room = 110): { metres: number; pixels: number } {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  let metres = steps[0];
  for (const s of steps) if (s / metresPerPixel <= room) metres = s;
  return { metres, pixels: metres / metresPerPixel };
}
