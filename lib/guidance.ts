// Turns a route's line into a few plain steps for the team, named after the
// places of this site: where to leave from, what to go along, which landmark
// to keep on which side, where to enter the person's zone and how far in.
//
// Plain code, no model: the same line always gives the same words.

// It imports nothing that needs the server, so a phone's page can use it too.

import type { Place, Point, Site } from "./shapes.ts";

function centre(place: Place): Point {
  return { x: place.x + place.width / 2, y: place.y + place.height / 2 };
}

function area(place: Place): number {
  return place.width * place.height;
}

function contains(place: Place, p: Point): boolean {
  return p.x >= place.x && p.x <= place.x + place.width && p.y >= place.y && p.y <= place.y + place.height;
}

export type Step = {
  kind: "leave" | "go" | "enter" | "arrive";
  text: string;
  /** Metres walked in this step; 0 for "leave". */
  metres: number;
  /** Metres along the line where this step starts to be the one to follow. */
  from: number;
  /** The place the step is about, if it has one. */
  place: string | null;
  /** True when this stretch is on staff-only ground. */
  staff: boolean;
  /** Which way the line bends where this step starts: what the arrow on the team's screen shows. */
  turn: Turn;
  /** The label of a Sylo pole standing where this step ends, if there is one: "MFW-3". */
  pole: string | null;
};

export type Turn = "straight" | "slight-left" | "left" | "sharp-left" | "slight-right" | "right" | "sharp-right" | "arrive";

/** Options for `guide`. */
export type GuideOptions = {
  /** The team is already on its way (a changed route, a reload mid-way): nothing is said about leaving. */
  underway?: boolean;
};

/** A pole counts as "where the step ends" when it stands this close. */
const POLE_M = 20;
/** How far before and after a spot the line is looked at to tell its bend. */
const BEND_M = 15;

/** The spot a number of metres along a line. */
function spotAt(points: Point[], along: number): Point {
  let left = Math.max(0, along);
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= len && len > 0) return { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len };
    left -= len;
  }
  return points[points.length - 1];
}

/** How the line bends at a spot: from the stretch just before it to the stretch just after. */
export function turnAt(points: Point[], along: number): Turn {
  const before = spotAt(points, along - BEND_M);
  const here = spotAt(points, along);
  const after = spotAt(points, along + BEND_M);
  const ax = here.x - before.x;
  const ay = here.y - before.y;
  const bx = after.x - here.x;
  const by = after.y - here.y;
  if (Math.hypot(ax, ay) < 1 || Math.hypot(bx, by) < 1) return "straight";
  // y grows downward on the plan, so a positive angle is a turn to the right.
  const angle = (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI;
  const size = Math.abs(angle);
  if (size < 20) return "straight";
  if (size < 55) return angle > 0 ? "slight-right" : "slight-left";
  if (size < 125) return angle > 0 ? "right" : "left";
  // Almost back the way the team came.
  return angle > 0 ? "sharp-right" : "sharp-left";
}

type PoleLike = { label: string; x: number; y: number };

function poleNear(site: Site, p: Point): string | null {
  const poles = (site as Site & { poles?: PoleLike[] }).poles ?? [];
  let best: string | null = null;
  let bestD = POLE_M;
  for (const pole of poles) {
    const d = Math.hypot(pole.x - p.x, pole.y - p.y);
    if (d <= bestD) {
      best = pole.label;
      bestD = d;
    }
  }
  return best;
}

/** Gives each step its arrow and, where one stands at its end, its pole. */
function finish(site: Site, points: Point[], steps: Omit<Step, "turn" | "pole">[]): Step[] {
  return steps.map((step, i) => {
    const next = steps[i + 1];
    const turn: Turn = step.kind === "arrive" ? "arrive" : step.kind === "leave" || step.from <= 0 ? "straight" : turnAt(points, step.from);
    // The last two steps end at the person, not at a pole.
    const pole = next && step.kind !== "arrive" && step.kind !== "enter" && next.from > step.from ? poleNear(site, spotAt(points, next.from)) : null;
    return { ...step, turn, pole };
  });
}

const SAMPLE_M = 5;
/** A stretch shorter than this is not worth a step of its own. */
const SHORT_M = 20;
const MOST_MIDDLE_STEPS = 4;
const LANDMARK_M = 130;
/** How far before a zone's edge the "enter" step is said. */
const ANNOUNCE_M = 25;
/** A first stretch at least this long gets its own "head west" step. */
const HEAD_M = 40;
const BESIDE_M = 60;

function metres(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function smallestPlaceAt(places: Place[], p: Point): Place | null {
  let best: Place | null = null;
  for (const place of places) {
    if (contains(place, p) && (best === null || area(place) < area(best))) best = place;
  }
  return best;
}

function groundAt(site: Site, p: Point): string {
  const w = site.walkable;
  if (!w) return ".";
  const col = Math.min(w.cols - 1, Math.max(0, Math.floor(p.x / w.cell)));
  const row = Math.min(w.rows - 1, Math.max(0, Math.floor(p.y / w.cell)));
  return w.grid[row]?.[col] ?? ".";
}

/** Points every few metres along the line, the first and the last included. */
function samples(points: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const n = Math.max(1, Math.round(metres(a, b) / SAMPLE_M));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  if (points.length > 0) out.push(points[points.length - 1]);
  return out;
}

type Run = { place: Place | null; from: Point; to: Point; metres: number; staff: number; /** Set when the stretch already has its sentence. */ words?: string };

/** The field a zone is part of: "main" for "main-arena-front-east". Null for anything that is not a field's zone. */
function fieldOf(place: Place | null): string | null {
  if (!place || place.type !== "arena") return null;
  const cut = place.id.indexOf("-arena");
  return cut > 0 ? place.id.slice(0, cut) : null;
}

/** The words two names start with in common: "Main Field" for "Main Field Front East" and "Main Field Back West". */
function sharedStart(a: string, b: string): string {
  const x = a.split(" ");
  const y = b.split(" ");
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return x.slice(0, n).join(" ");
}

/**
 * Zones of one field walked one after another are one thing to a person on
 * foot: "Cross Main Field for 260 m, from Front East to Back West".
 */
function joinFields(runs: Run[], startOf: Map<Run, number>): Run[] {
  const out: Run[] = [];
  let i = 0;
  while (i < runs.length) {
    const field = fieldOf(runs[i].place);
    let j = i + 1;
    while (field !== null && j < runs.length && fieldOf(runs[j].place) === field) j++;
    const first = runs[i];
    const last = runs[j - 1];
    const name = first.place && last.place ? sharedStart(first.place.name, last.place.name) : "";
    if (j - i < 2 || !name || !first.place || !last.place) {
      out.push(first);
      i++;
      continue;
    }
    let metres = 0;
    let staff = 0;
    for (const run of runs.slice(i, j)) {
      metres += run.metres;
      staff += run.staff;
    }
    const part = (place: Place) => place.name.slice(name.length).trim();
    const joined: Run = {
      place: first.place,
      from: first.from,
      to: last.to,
      metres,
      staff,
      words: `Cross ${name} for ${round10(metres)} m, from ${part(first.place)} to ${part(last.place)}.`,
    };
    startOf.set(joined, startOf.get(first) ?? 0);
    out.push(joined);
    i = j;
  }
  return out;
}

function runsAlong(site: Site, points: Point[]): Run[] {
  const runs: Run[] = [];
  const pts = samples(points);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    // Open ground between two places belongs to the stretch before it.
    const place = smallestPlaceAt(site.places, p) ?? runs[runs.length - 1]?.place ?? null;
    const step = i === 0 ? 0 : metres(pts[i - 1], p);
    const staff = groundAt(site, p) === "s" ? step : 0;
    const last = runs[runs.length - 1];
    if (last && last.place?.id === place?.id) {
      last.to = p;
      last.metres += step;
      last.staff += staff;
    } else {
      if (last) {
        last.to = p;
        last.metres += step;
        last.staff += staff;
        runs.push({ place, from: p, to: p, metres: 0, staff: 0 });
      } else {
        runs.push({ place, from: p, to: p, metres: step, staff });
      }
    }
  }
  return runs;
}

/** Short stretches in the middle are folded into the one before, so the list stays short. */
function fold(runs: Run[]): Run[] {
  const out: Run[] = [];
  runs.forEach((run, i) => {
    const edge = i === 0 || i === runs.length - 1;
    const before = out[out.length - 1];
    if (!edge && before && out.length > 1 && run.metres < SHORT_M) {
      before.to = run.to;
      before.metres += run.metres;
      before.staff += run.staff;
    } else if (before && family(before.place) === family(run.place) && !(i === runs.length - 1)) {
      before.to = run.to;
      before.metres += run.metres;
      before.staff += run.staff;
    } else {
      out.push({ ...run });
    }
  });
  return out;
}

/** Where a landmark is for someone walking from `from` to `to`. */
function side(from: Point, to: Point, landmark: Point): "left" | "right" | "ahead" | "behind" {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lx = landmark.x - to.x;
  const ly = landmark.y - to.y;
  const along = dx * lx + dy * ly;
  // y grows downward on the plan, so a positive cross product is to the right.
  const cross = dx * ly - dy * lx;
  if (Math.abs(along) > Math.abs(cross)) return along > 0 ? "ahead" : "behind";
  return cross > 0 ? "right" : "left";
}

function sideWords(s: "left" | "right" | "ahead" | "behind"): string {
  if (s === "ahead") return "ahead of you";
  if (s === "behind") return "behind you";
  return `to your ${s}`;
}

/** Stretches that read as one thing to a person walking: the pit sections in front of one stage. */
function family(place: Place | null): string | null {
  if (!place) return null;
  return place.id.includes("pit") ? "pit" : place.id;
}

function edgeName(zone: Place, p: Point): string {
  const c = centre(zone);
  const dx = (p.x - c.x) / (zone.width / 2);
  const dy = (p.y - c.y) / (zone.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? "west" : "east";
  return dy < 0 ? "north" : "south";
}

/** The way from one spot to another as a compass word. North is up on the plan. */
function compass(from: Point, to: Point): string {
  const names = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
  const turn = Math.atan2(to.y - from.y, to.x - from.x); // y grows downward
  return names[((Math.round(turn / (Math.PI / 4)) % 8) + 8) % 8];
}

/** How far a spot is from a place's edge; 0 inside it. */
function gapTo(place: Place, p: Point): number {
  const dx = Math.max(place.x - p.x, 0, p.x - (place.x + place.width));
  const dy = Math.max(place.y - p.y, 0, p.y - (place.y + place.height));
  return Math.hypot(dx, dy);
}

/** The nearest place that is not a field or a stage, close enough to be "beside" the spot. */
function beside(site: Site, p: Point): Place | null {
  let best: Place | null = null;
  let bestD = BESIDE_M;
  for (const place of site.places) {
    const d = gapTo(place, p);
    if (d < bestD) {
      best = place;
      bestD = d;
    }
  }
  return best;
}

function round10(m: number): number {
  return Math.max(10, Math.round(m / 10) * 10);
}

function nearestStage(site: Site, p: Point, within: number): Place | null {
  let best: Place | null = null;
  let bestD = within;
  for (const place of site.places) {
    if (place.type !== "stage") continue;
    const d = metres(centre(place), p);
    if (d < bestD) {
      best = place;
      bestD = d;
    }
  }
  return best;
}

function middleText(site: Site, run: Run): string {
  const place = run.place;
  const m = round10(run.metres);
  const staff = run.staff > run.metres / 2;
  const mid = { x: (run.from.x + run.to.x) / 2, y: (run.from.y + run.to.y) / 2 };
  let text: string;
  if (!place) {
    text = `Go ${m} m over open ground`;
  } else if (place.id.includes("pit")) {
    const stage = nearestStage(site, mid, 1e9);
    text = `Go ${m} m along the pit in front of ${stage ? stage.name : "the stage"}`;
  } else if (staff || place.type === "backstage" || place.type === "gate") {
    text = `Take the staff way through ${place.name}, ${m} m`;
  } else if (place.type === "junction" && (run.metres > 120 || /lane|promenade/i.test(place.name))) {
    text = `Follow ${place.name} for ${m} m`;
  } else if (place.type === "junction") {
    text = `Cross ${place.name}, ${m} m`;
  } else if (place.type === "arena") {
    text = `Go ${m} m through ${place.name}`;
  } else {
    text = `Pass ${place.name}, ${m} m`;
  }
  // A stage close by is the easiest thing to steer by.
  const stage = place?.id.includes("pit") ? null : nearestStage(site, mid, LANDMARK_M);
  if (stage && run.metres >= SHORT_M && place?.id !== stage.id) {
    const where = side(run.from, run.to, centre(stage));
    if (where === "left" || where === "right") text += `, ${stage.name} on your ${where}`;
  }
  return `${text}.`;
}

/**
 * The steps for a route's line. `points` goes from the team to the person.
 * With fewer than two points there is nothing to say.
 */
export function guide(site: Site, points: Point[], options: GuideOptions = {}): Step[] {
  return finish(site, points, plainSteps(site, points, options));
}

function plainSteps(site: Site, points: Point[], options: GuideOptions): Omit<Step, "turn" | "pole">[] {
  const underway = options.underway === true;
  if (points.length < 2) return [];
  const runs = fold(runsAlong(site, points));
  if (runs.length === 0) return [];
  const first = runs[0];
  const last = runs[runs.length - 1];
  // Where each stretch starts, in metres along the line.
  const startOf = new Map<Run, number>();
  let walked = 0;
  for (const run of runs) {
    startOf.set(run, walked);
    walked += run.metres;
  }
  const lastStart = startOf.get(last) ?? 0;
  const person = points[points.length - 1];
  const steps: Omit<Step, "turn" | "pole">[] = [];

  const near = first.place ? null : beside(site, points[0]);
  // A team that is already walking is not told to leave anywhere.
  if (!underway) steps.push({
    kind: "leave",
    text: first.place ? `Leave ${first.place.name}.` : near ? `Set off from beside ${near.name}.` : "Set off.",
    metres: 0,
    from: 0,
    place: first.place?.id ?? null,
    staff: false,
  });

  // The whole way is inside one place: only "arrive" is left to say.
  if (runs.length === 1) {
    const total = Math.round(metres(points[0], person));
    steps.push({
      kind: "arrive",
      text: `The person is ${round10(total)} m away, inside ${first.place?.name ?? "this area"}.`,
      metres: total,
      from: underway ? 0 : Math.min(ANNOUNCE_M, total / 2),
      place: first.place?.id ?? null,
      staff: false,
    });
    return steps;
  }

  // A long first stretch is a step of its own: which way to head, and toward what.
  if (first.metres >= HEAD_M || underway) {
    const toward = runs[1].place;
    const across = first.place && first.place.type !== "medical" && first.place.type !== "security" ? ` across ${first.place.name}` : "";
    steps.push({
      kind: "go",
      text: `${underway ? "Keep going" : "Head"} ${compass(first.from, first.to)} for ${round10(first.metres)} m${across}${toward ? `, toward ${toward.name}` : ""}.`,
      metres: Math.round(first.metres),
      from: underway ? 0 : 10,
      place: first.place?.id ?? null,
      staff: first.staff > first.metres / 2,
    });
  }

  let middle = joinFields(runs.slice(1, -1), startOf);
  if (middle.length > MOST_MIDDLE_STEPS) {
    const keep = new Set([...middle].sort((a, b) => b.metres - a.metres).slice(0, MOST_MIDDLE_STEPS));
    middle = middle.filter((r) => keep.has(r));
  }
  for (const run of middle) {
    steps.push({
      kind: "go",
      text: run.words ?? middleText(site, run),
      metres: Math.round(run.metres),
      from: Math.round(startOf.get(run) ?? 0),
      place: run.place?.id ?? null,
      staff: run.staff > run.metres / 2,
    });
  }

  const before = runs[runs.length - 2];
  const zone = last.place;
  if (zone) {
    // The place before is named only when no step has just said it.
    const said = steps[steps.length - 1]?.place;
    const from = before.place && before.place.id !== zone.id && before.place.id !== said ? `, coming from ${before.place.name}` : "";
    steps.push({
      kind: "enter",
      text: `Enter ${zone.name} on its ${edgeName(zone, last.from)} side${from}.`,
      metres: 0,
      // Said a little before the edge, so the team is ready for it.
      from: Math.max(0, Math.round(lastStart - ANNOUNCE_M)),
      place: zone.id,
      staff: false,
    });
  }
  const inM = Math.round(last.metres);
  const stage = zone?.type === "arena" ? nearestStage(site, person, 1e9) : null;
  let where = "";
  if (zone) {
    where = `, near its ${edgeName(zone, person)} edge`;
    const c = centre(zone);
    if (Math.abs(person.x - c.x) < zone.width / 6 && Math.abs(person.y - c.y) < zone.height / 6) where = ", near its middle";
  }
  steps.push({
    kind: "arrive",
    text: `The person is ${round10(inM)} m in${where}${stage ? `. ${stage.name} is ${sideWords(side(last.from, person, centre(stage)))}` : ""}.`,
    metres: inM,
    from: Math.round(lastStart),
    place: zone?.id ?? null,
    staff: false,
  });
  return steps;
}
