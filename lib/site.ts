// Reads the festival schematic and checks it. The five rules are the ones in
// the contract; the backend refuses to start on a site that breaks any of them.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Place, Point, Site } from "./shapes.ts";

const PLACE_TYPES = [
  "stage", "arena", "junction", "entrance", "gate", "food",
  "service", "medical", "security", "backstage", "hub",
];
const PATH_USES = ["public", "emergency", "service"];
const ID_FORM = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function centre(place: Place): Point {
  return { x: place.x + place.width / 2, y: place.y + place.height / 2 };
}

export function area(place: Place): number {
  return place.width * place.height;
}

export function contains(place: Place, p: Point): boolean {
  return p.x >= place.x && p.x <= place.x + place.width && p.y >= place.y && p.y <= place.y + place.height;
}

/** The place that holds a point. Where rectangles overlap, the smallest wins. */
export function placeAt(site: Site, p: Point): Place | null {
  let best: Place | null = null;
  for (const place of site.places) {
    if (contains(place, p) && (best === null || area(place) < area(best))) best = place;
  }
  return best;
}

function isNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Every problem with a site, as plain sentences. An empty list means the site is good. */
export function checkSite(input: unknown): string[] {
  const problems: string[] = [];
  const site = input as Site;

  if (!site || typeof site !== "object" || !Array.isArray(site.places) || !Array.isArray(site.paths)) {
    return ["The site file must be an object with a list of places and a list of paths."];
  }
  if (!isNumber(site.width) || !isNumber(site.height) || site.width <= 0 || site.height <= 0) {
    problems.push("The site needs a width and a height in metres, both above zero.");
  }

  // The form of each place and path.
  for (const p of site.places) {
    const label = `Place "${p?.id ?? "?"}"`;
    if (typeof p?.id !== "string" || !ID_FORM.test(p.id)) {
      problems.push(`${label}: the id must be lower case words joined by hyphens.`);
    }
    if (typeof p?.name !== "string" || p.name === "") problems.push(`${label} has no name.`);
    if (!PLACE_TYPES.includes(p?.type)) problems.push(`${label} has an unknown type "${p?.type}".`);
    if (![p?.x, p?.y, p?.width, p?.height].every(isNumber) || p.width <= 0 || p.height <= 0) {
      problems.push(`${label} needs x, y, width and height as numbers, with width and height above zero.`);
    }
  }
  for (const path of site.paths) {
    const label = `Path "${path?.from}" to "${path?.to}"`;
    if (!PATH_USES.includes(path?.use)) problems.push(`${label} has an unknown use "${path?.use}".`);
    if (!isNumber(path?.width) || path.width <= 0) problems.push(`${label} needs a width above zero.`);
    if (path?.from === path?.to) problems.push(`${label} joins a place to itself.`);
  }

  // Rule 1: ids are unique, and every path joins two places that exist.
  const byId = new Map<string, Place>();
  for (const p of site.places) {
    if (byId.has(p.id)) problems.push(`Rule 1: the id "${p.id}" is used by more than one place.`);
    byId.set(p.id, p);
  }
  for (const path of site.paths) {
    for (const end of [path.from, path.to]) {
      if (!byId.has(end)) {
        problems.push(`Rule 1: the path "${path.from}" to "${path.to}" names "${end}", which is not a place.`);
      }
    }
  }

  // Rule 2: every place lies inside the plan.
  for (const p of site.places) {
    if (p.x < 0 || p.y < 0 || p.x + p.width > site.width || p.y + p.height > site.height) {
      problems.push(`Rule 2: "${p.id}" reaches outside the plan.`);
    }
  }

  // Rule 3: no two arenas overlap. Sharing an edge is fine.
  const arenas = site.places.filter((p) => p.type === "arena");
  for (let i = 0; i < arenas.length; i++) {
    for (let j = i + 1; j < arenas.length; j++) {
      const a = arenas[i];
      const b = arenas[j];
      const apart =
        a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      if (!apart) problems.push(`Rule 3: the arenas "${a.id}" and "${b.id}" overlap.`);
    }
  }

  // Rule 4: every place can be reached from every other place.
  const joined = new Map<string, Set<string>>();
  for (const p of site.places) joined.set(p.id, new Set());
  for (const path of site.paths) {
    if (byId.has(path.from) && byId.has(path.to) && path.from !== path.to) {
      joined.get(path.from)!.add(path.to);
      joined.get(path.to)!.add(path.from);
    }
  }
  if (site.places.length > 0) {
    const seen = new Set<string>([site.places[0].id]);
    const queue = [site.places[0].id];
    while (queue.length > 0) {
      for (const next of joined.get(queue.pop()!)!) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    const cut = [...byId.keys()].filter((id) => !seen.has(id));
    if (cut.length > 0) {
      problems.push(`Rule 4: these places cannot be reached from "${site.places[0].id}": ${cut.join(", ")}.`);
    }
  } else {
    problems.push("The site has no places.");
  }

  // Rule 5: every arena is joined to at least two other places.
  for (const a of arenas) {
    const count = joined.get(a.id)?.size ?? 0;
    if (count < 2) {
      problems.push(`Rule 5: the arena "${a.id}" is joined to ${count} other place${count === 1 ? "" : "s"}; it needs at least two.`);
    }
  }

  return problems;
}

let loaded: Site | null = null;

function realSiteFile(): string {
  return path.join(process.cwd(), "data", "site.json");
}

function customFolder(): string {
  return path.join(process.cwd(), "data", "custom");
}

/** Where the event builder keeps the site it made: the site, its teams and how many people it expects. */
export function customFiles() {
  const folder = customFolder();
  return { folder, site: path.join(folder, "site.json"), teams: path.join(folder, "teams.json"), schedule: path.join(folder, "schedule.json"), meta: path.join(folder, "meta.json"), active: path.join(folder, "active") };
}

/** True while the app runs on the site made in the event builder. */
export function usingCustom(): boolean {
  const files = customFiles();
  return existsSync(files.active) && existsSync(files.site);
}

/** Forgets the site read earlier, so the next question reads the file in use now. */
export function forgetSite() {
  loaded = null;
}

/** True while there is no data/site.json and the small placeholder site is in use. */
export function usingPlaceholder(): boolean {
  return !existsSync(realSiteFile());
}

/** The site in use: data/site.json if it exists, the placeholder if not. Throws if it breaks a rule. */
export function loadSite(): Site {
  if (loaded) return loaded;
  const real = realSiteFile();
  const file = usingCustom() ? customFiles().site : existsSync(real) ? real : path.join(process.cwd(), "data", "site.placeholder.json");
  let site: unknown;
  try {
    site = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`The site file ${file} could not be read as JSON: ${(e as Error).message}`);
  }
  const problems = checkSite(site);
  if (problems.length > 0) {
    throw new Error(`The site file ${file} cannot be used:\n- ${problems.join("\n- ")}`);
  }
  loaded = site as Site;
  return loaded;
}
