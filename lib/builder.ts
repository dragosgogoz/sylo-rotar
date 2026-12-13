// The event builder: turns a few drawn boxes into a whole site the rest of
// the app can run on. Plain code, no files and no clock, so it can be tested.
//
// The organiser (or the AI draft) gives the places. From them this makes the
// paths that join them, the ground the routes are searched over, the Sylo
// poles and a first set of teams.

import type { Path, Place, PlaceType, Site, Walkable } from "./shapes.ts";
import type { TeamSeed } from "./cases.ts";

export type DraftPlace = { name: string; type: PlaceType; x: number; y: number; width: number; height: number };
export type Draft = { name: string; width: number; height: number; people: number; places: DraftPlace[] };
export type Pole = { id: string; label: string; x: number; y: number; place: string };
export type SetLine = { artist: string; stage: string; set_start: string; set_end: string; expected_crowd: number };
export type Built = { site: Site & { poles: Pole[] }; teams: TeamSeed[]; schedule: SetLine[]; people: number; problems: string[] };

export const BUILDER_TYPES: PlaceType[] = ["stage", "arena", "food", "entrance", "junction", "medical", "security", "hub", "backstage", "service", "gate"];
/** Boxes sit on a finer net than the ground's squares, so they can follow a plan closely. */
const STEP = 5;
const CELL = 10;
const POLE_EVERY_M = 70;
/** Ground nobody walks on. */
const SOLID: PlaceType[] = ["stage", "backstage", "hub"];

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "place";
}

function mid(p: { x: number; y: number; width: number; height: number }) {
  return { x: p.x + p.width / 2, y: p.y + p.height / 2 };
}

/** The gap between two boxes, in metres; zero when they touch or overlap. */
function gap(a: Place, b: Place): number {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
  return Math.hypot(dx, dy);
}

/** Keeps the numbers sane and every box inside the plan. */
export function tidy(draft: Draft): Draft {
  const width = Math.round(Math.min(3000, Math.max(200, Number(draft.width) || 800)) / CELL) * CELL;
  const height = Math.round(Math.min(3000, Math.max(200, Number(draft.height) || 600)) / CELL) * CELL;
  const places = (Array.isArray(draft.places) ? draft.places : []).slice(0, 60).map((p) => {
    const w = Math.min(width - 2 * CELL, Math.max(CELL, Math.round((Number(p.width) || 40) / STEP) * STEP));
    const h = Math.min(height - 2 * CELL, Math.max(CELL, Math.round((Number(p.height) || 40) / STEP) * STEP));
    const x = Math.min(width - CELL - w, Math.max(CELL, Math.round((Number(p.x) || 0) / STEP) * STEP));
    const y = Math.min(height - CELL - h, Math.max(CELL, Math.round((Number(p.y) || 0) / STEP) * STEP));
    const type = BUILDER_TYPES.includes(p.type) ? p.type : "junction";
    return { name: String(p.name || type).slice(0, 40), type, x, y, width: w, height: h };
  });
  return {
    name: String(draft.name || "New event").slice(0, 60),
    width,
    height,
    people: Math.round(Math.min(500_000, Math.max(500, Number(draft.people) || 20_000))),
    places,
  };
}

export function buildSite(input: Draft): Built {
  const draft = tidy(input);
  const problems: string[] = [];

  // Ids from the names, each one once.
  const used = new Set<string>();
  const places: Place[] = draft.places.map((p) => {
    let id = slug(p.name);
    for (let n = 2; used.has(id); n++) id = `${slug(p.name)}-${n}`;
    used.add(id);
    return { id, ...p };
  });

  if (places.length < 3) problems.push("Add at least three places.");
  if (!places.some((p) => p.type === "medical")) problems.push("Add at least one medical post, so there is a medic to send.");
  if (!places.some((p) => p.type === "security")) problems.push("Add at least one security post.");
  if (!places.some((p) => p.type === "arena")) problems.push("Add at least one field where the crowd stands.");
  const arenas = places.filter((p) => p.type === "arena");
  for (let i = 0; i < arenas.length; i++) {
    for (let j = i + 1; j < arenas.length; j++) {
      const a = arenas[i];
      const b = arenas[j];
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      if (!apart) problems.push(`The fields "${a.name}" and "${b.name}" overlap. Move one of them.`);
    }
  }

  // Paths: every place to its two nearest, then whatever is still cut off to its nearest joined place.
  const paths: Path[] = [];
  const joined = new Set<string>();
  const join = (a: Place, b: Place) => {
    const key = [a.id, b.id].sort().join(">");
    if (a.id === b.id || joined.has(key)) return;
    joined.add(key);
    paths.push({ from: a.id, to: b.id, use: "public", width: 10 });
  };
  for (const p of places) {
    const near = places.filter((q) => q !== p).sort((a, b) => gap(p, a) - gap(p, b));
    near.slice(0, 2).forEach((q) => join(p, q));
  }
  const group = new Map<string, string>(places.map((p) => [p.id, p.id]));
  const root = (id: string): string => (group.get(id) === id ? id : root(group.get(id)!));
  const merge = () => paths.forEach((path) => group.set(root(path.from), root(path.to)));
  merge();
  for (let guard = 0; guard < places.length; guard++) {
    const first = places[0] ? root(places[0].id) : "";
    const out = places.filter((p) => root(p.id) !== first);
    if (out.length === 0) break;
    const inside = places.filter((p) => root(p.id) === first);
    let best: [Place, Place] | null = null;
    for (const a of out) for (const b of inside) if (!best || gap(a, b) < gap(best[0], best[1])) best = [a, b];
    if (!best) break;
    join(best[0], best[1]);
    merge();
  }

  // The ground: open everywhere inside the fence, except under what is built.
  const cols = draft.width / CELL;
  const rows = draft.height / CELL;
  const grid: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      const at = { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
      const edge = r === 0 || c === 0 || r === rows - 1 || c === cols - 1;
      const on = places.filter((p) => at.x >= p.x && at.x < p.x + p.width && at.y >= p.y && at.y < p.y + p.height);
      if (edge || on.some((p) => SOLID.includes(p.type))) line += "#";
      // An emergency lane drawn by the organiser stays a lane wherever it crosses a field or a crossing.
      else if (on.some((p) => p.type === "service")) line += "e";
      else if (on.length > 0 && on.every((p) => p.type === "medical" || p.type === "security")) line += "s";
      else line += ".";
    }
    grid.push(line);
  }
  const walkable: Walkable = { cell: CELL, cols, rows, key: { "#": "blocked", ".": "public ground", e: "emergency lane", s: "staff only" }, grid };

  // Sylo poles: an even net over the public ground.
  const poles: Pole[] = [];
  for (let y = POLE_EVERY_M / 2; y < draft.height; y += POLE_EVERY_M) {
    for (let x = POLE_EVERY_M / 2; x < draft.width; x += POLE_EVERY_M) {
      const row = Math.floor(y / CELL);
      const col = Math.floor(x / CELL);
      if (grid[row]?.[col] !== ".") continue;
      const here = places.find((p) => x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height);
      const nearest = here ?? [...places].sort((a, b) => Math.hypot(mid(a).x - x, mid(a).y - y) - Math.hypot(mid(b).x - x, mid(b).y - y))[0];
      if (!nearest) continue;
      const n = poles.length + 1;
      poles.push({ id: `pole-${n}`, label: `P-${n}`, x: col * CELL + CELL / 2, y: row * CELL + CELL / 2, place: nearest.id });
    }
  }

  // Teams: two medics at each medical post, two guards at each security post, a steward at each way in and crossing.
  const teams: TeamSeed[] = [];
  const add = (kind: TeamSeed["kind"], word: string, place: Place) => {
    const n = teams.filter((t) => t.kind === kind).length + 1;
    teams.push({ id: `${kind}-${n}`, name: `${word} ${n}`, kind, place: place.id });
  };
  for (const p of places.filter((q) => q.type === "medical")) [0, 1].forEach(() => add("medic", "Medic", p));
  for (const p of places.filter((q) => q.type === "security")) [0, 1].forEach(() => add("security", "Security", p));
  const posts = places.filter((q) => q.type === "entrance" || q.type === "junction").slice(0, 8);
  for (const p of posts.length > 0 ? posts : places.slice(0, 1)) add("steward", "Steward", p);

  // A first line-up, so the crowd has somewhere to go: three sets on each stage, the biggest stage getting the headline.
  const stages = places.filter((p) => p.type === "stage").sort((a, b) => b.width * b.height - a.width * a.height);
  const schedule: SetLine[] = [];
  stages.forEach((stage, n) => {
    const shares = n === 0 ? [0.2, 0.4, 0.85] : [0.06, 0.1, 0.14];
    const hours = [["18:00", "19:00"], ["20:00", "21:15"], ["22:30", "23:59"]];
    shares.forEach((share, i) => {
      schedule.push({ artist: `${stage.name} set ${i + 1}`, stage: stage.id, set_start: `2027-08-06T${hours[i][0]}`, set_end: `2027-08-06T${hours[i][1]}`, expected_crowd: Math.round(draft.people * share) });
    });
  });

  const site = { name: draft.name, width: draft.width, height: draft.height, places, paths, walkable, poles };
  return { site, teams, schedule, people: draft.people, problems };
}

/** A sensible first layout when the AI cannot be asked: one stage, its field, food, ways in and posts. */
export function templateDraft(name: string, width: number, height: number, people: number): Draft {
  const w = width;
  const h = height;
  const box = (label: string, type: PlaceType, x: number, y: number, bw: number, bh: number): DraftPlace => ({
    name: label, type, x: Math.round(x * w), y: Math.round(y * h), width: Math.round(bw * w), height: Math.round(bh * h),
  });
  const draft = tidy({
    name, width, height, people,
    places: [
      box("Main Stage", "stage", 0.3, 0.04, 0.4, 0.1),
      box("Backstage", "backstage", 0.72, 0.04, 0.14, 0.1),
      box("Main Field Front", "arena", 0.25, 0.16, 0.5, 0.18),
      box("Main Field Back", "arena", 0.25, 0.34, 0.5, 0.18),
      box("Second Stage", "stage", 0.04, 0.4, 0.08, 0.2),
      box("Second Field", "arena", 0.13, 0.56, 0.2, 0.2),
      box("Food Court", "food", 0.62, 0.58, 0.26, 0.16),
      box("Central Crossing", "junction", 0.42, 0.58, 0.14, 0.12),
      box("Medical Post Stage", "medical", 0.78, 0.2, 0.08, 0.08),
      box("Medical Post South", "medical", 0.36, 0.8, 0.08, 0.08),
      box("Security Post West", "security", 0.12, 0.2, 0.08, 0.08),
      box("Security Post East", "security", 0.86, 0.44, 0.08, 0.08),
      box("Main Entrance", "entrance", 0.44, 0.88, 0.14, 0.08),
      box("East Entrance", "entrance", 0.88, 0.7, 0.08, 0.12),
      box("Control Room", "hub", 0.04, 0.04, 0.1, 0.08),
    ],
  });
  // After rounding to the grid the back field starts exactly where the front one ends.
  const front = draft.places.find((p) => p.name === "Main Field Front");
  const back = draft.places.find((p) => p.name === "Main Field Back");
  if (front && back) back.y = front.y + front.height;
  return draft;
}
