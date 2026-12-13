// The one Book the server works on. It lives in memory and is saved to
// data/state.json after each change, so a restart keeps the cases.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type Book, type TeamSeed, type Tools, checkTeams, newBook } from "./cases.ts";
import { type Crowd, type SetRow, crowdDensity, crowdLevels, dotIn, newCrowd, stepCrowd } from "./crowd.ts";
import {
  type Field, type Kept, fieldTo, groundOf, keepOrChange, minutesAlong, minutesFrom, squareOf, straightMinutes, straightRoute, wayFrom,
  describeWay, pullLine, speeds, squaresAhead, walkLine,
} from "./route.ts";
import { CAMERAS, FRESH_MS, type Watch, newWatch, withCameras } from "./ai/cameras.ts";
import type { Case, Level, Point, Route, Team } from "./shapes.ts";
import { centre, customFiles, forgetSite, loadSite, usingCustom, usingPlaceholder } from "./site.ts";

// Kept on globalThis so every address, and every reload in development, shares one Book and one Crowd.
const shelf = globalThis as {
  __syloBook?: Book;
  __syloCrowd?: Crowd;
  __syloCrowdAt?: number;
  __syloWarned?: { [placeId: string]: string };
  __syloFields?: Map<number, { at: number; field: Field }>;
  __syloRoutes?: Map<string, Walk>;
  __syloWatch?: Watch;
  __syloBlocked?: { [placeId: string]: number };
};

/** The crowd takes one step a second. After a long pause it does not try to catch up on all of it. */
const STEP_MS = 1000;
const MOST_STEPS_AT_ONCE = 20;

function loadSchedule(): SetRow[] {
  // A site from the event builder brings the line-up the builder made for it.
  if (usingCustom()) {
    try {
      const rows = JSON.parse(readFileSync(customFiles().schedule, "utf8"));
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  }
  const name = usingPlaceholder() ? "schedule.placeholder.json" : "schedule.json";
  const file = path.join(process.cwd(), "data", name);
  if (!existsSync(file)) return [];
  try {
    const rows = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(rows) ? rows : [];
  } catch (e) {
    throw new Error(`The schedule file ${file} could not be read: ${(e as Error).message}`);
  }
}

function freshCrowd(): Crowd {
  // The real site is for 150,000 people; the placeholder is much smaller. Four in ten are in at the start.
  let people = usingPlaceholder() ? 60_000 : 150_000;
  if (usingCustom()) {
    try {
      people = Number(JSON.parse(readFileSync(customFiles().meta, "utf8")).people) || 20_000;
    } catch {
      people = 20_000;
    }
  }
  return newCrowd(loadSite(), loadSchedule(), { people, on_site_share: 0.4 }, Math.random);
}

/**
 * The crowd, brought up to now. It moves when someone asks for it, one step
 * for each second since the last time, so every screen sees the same crowd
 * and nothing runs while nobody is looking.
 */
export function crowd(): Crowd {
  const now = Date.now();
  if (!shelf.__syloCrowd) {
    shelf.__syloCrowd = freshCrowd();
    shelf.__syloCrowdAt = now;
  }
  const due = Math.floor((now - shelf.__syloCrowdAt!) / STEP_MS);
  if (due > 0) {
    for (let i = 0; i < Math.min(due, MOST_STEPS_AT_ONCE); i++) stepCrowd(shelf.__syloCrowd, Math.random);
    shelf.__syloCrowdAt = now;
  }
  return shelf.__syloCrowd;
}

/** What the cameras last read. Kept in memory only. */
export function watch(): Watch {
  return (shelf.__syloWatch ??= newWatch());
}

/**
 * The level of every place now. A camera's fresh reading comes first; where no
 * camera is watching, the simulated crowd answers. Everything that needs a
 * level (the map, the warnings, the routes) asks here.
 */
export function levelsNow(): { [placeId: string]: Level } {
  const out = withCameras(crowdLevels(crowd()), watch(), Date.now());
  for (const id of blockedNow()) out[id] = 5;
  return out;
}

const BLOCK_MS = 60_000;

/**
 * The demo story's sudden crowd: the place counts as packed at once, for a
 * minute, while the simulated people it called in are still pressing in.
 */
export function blockPlace(placeId: string) {
  (shelf.__syloBlocked ??= {})[placeId] = Date.now() + BLOCK_MS;
}

function blockedNow(): string[] {
  const all = (shelf.__syloBlocked ??= {});
  const now = Date.now();
  return Object.keys(all).filter((id) => all[id] > now);
}

/** A density in the middle of each level's band, for squares a camera speaks for. */
const LEVEL_DENSITY: { [L in Level]: number } = { 1: 0.25, 2: 0.75, 3: 1.5, 4: 3, 5: 5 };

/**
 * People per square metre on every square now. On the squares of a place a
 * camera has freshly read, the camera's level stands in for the simulation,
 * so the route follows what the camera saw.
 */
export function densityNow(): Float32Array {
  const c = crowd();
  const out = crowdDensity(c);
  const now = Date.now();
  const w = watch();
  for (const camera of CAMERAS) {
    const reading = w.readings[camera.id];
    if (!reading || now - reading.at > FRESH_MS) continue;
    for (const id of camera.places) {
      const p = c.site.places.findIndex((place) => place.id === id);
      if (p < 0) continue;
      for (const square of c.squares[p]) out[square] = LEVEL_DENSITY[reading.level];
    }
  }
  for (const id of blockedNow()) {
    const p = c.site.places.findIndex((place) => place.id === id);
    if (p >= 0) for (const square of c.squares[p]) out[square] = Math.max(out[square], LEVEL_DENSITY[5]);
  }
  return out;
}

/** When each warned place was first warned about. */
export function warned(): { [placeId: string]: string } {
  return (shelf.__syloWarned ??= {});
}

function stateFile(): string {
  return path.join(process.cwd(), "data", "state.json");
}

function loadSeeds(): TeamSeed[] {
  const site = loadSite();
  const name = usingPlaceholder() ? "teams.placeholder.json" : "teams.json";
  const file = usingCustom() ? customFiles().teams : path.join(process.cwd(), "data", name);
  let seeds: unknown;
  try {
    seeds = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`The team file ${file} could not be read: ${(e as Error).message}`);
  }
  const problems = checkTeams(site, seeds);
  if (problems.length > 0) {
    throw new Error(`The team file ${file} cannot be used:\n- ${problems.join("\n- ")}`);
  }
  return seeds as TeamSeed[];
}

function fresh(): Book {
  return newBook(loadSite(), loadSeeds());
}

function load(): Book {
  const start = fresh();
  if (!existsSync(stateFile())) return start;
  try {
    const saved = JSON.parse(readFileSync(stateFile(), "utf8")) as Book;
    const sameTeams =
      Array.isArray(saved.teams) &&
      saved.teams.length === start.teams.length &&
      start.teams.every((t) => saved.teams.some((s) => s.id === t.id && s.place === t.place));
    // A saved book is only reused for the same site and the same teams.
    if (saved.site === start.site && sameTeams && Array.isArray(saved.cases)) {
      // Cases saved before the wristband, the match code and the beacon key existed.
      for (const c of saved.cases) {
        c.wristband ??= null;
        c.flagged ??= false;
        c.code ??= `${c.colour[0].toUpperCase()}-${Number(c.id.replace(/\D/g, "")) || 0}`;
        c.beacon_key ??= randomBytes(12).toString("base64url");
      }
      return saved;
    }
  } catch {
    // An unreadable file is ignored; the next save replaces it.
  }
  return start;
}

export function book(): Book {
  if (!shelf.__syloBook) shelf.__syloBook = load();
  return shelf.__syloBook;
}

/** Call after every change. Written to a side file first, so a crash never leaves half a file. */
export function save() {
  const side = `${stateFile()}.tmp`;
  writeFileSync(side, JSON.stringify(book(), null, 2));
  renameSync(side, stateFile());
}

/** No cases, every team free at its post, and the crowd as it was at the start. */
/** Switches the whole app to the event builder's site, or back to the festival, and starts it clean. */
export function switchSite(which: "custom" | "main") {
  const files = customFiles();
  if (which === "custom") writeFileSync(files.active, "1");
  else rmSync(files.active, { force: true });
  forgetSite();
  (globalThis as { __syloDemo?: unknown }).__syloDemo = null;
  reset();
}

export function reset() {
  shelf.__syloBook = fresh();
  shelf.__syloCrowd = freshCrowd();
  shelf.__syloCrowdAt = Date.now();
  shelf.__syloWarned = {};
  shelf.__syloBlocked = {};
  shelf.__syloFields = new Map();
  shelf.__syloRoutes = new Map();
  shelf.__syloWatch = newWatch();
  save();
}

/** The route is worked out again every five seconds, not on every request. */
const ROUTE_EVERY_MS = 5000;

/**
 * The times from everywhere to a person, at the crowd's levels now. One search
 * serves every team, and it is kept for five seconds, so a screen asking once a
 * second does not start a search each time.
 */
function fieldFor(c: Case, now: number): Field | null {
  const ground = groundOf(loadSite());
  if (!ground) return null;
  const fields = (shelf.__syloFields ??= new Map());
  for (const [key, one] of fields) if (now - one.at >= ROUTE_EVERY_MS) fields.delete(key);
  const goal = squareOf(ground, c);
  const known = fields.get(goal);
  if (known) return known.field;
  const field = fieldTo(ground, levelsNow(), c, densityNow());
  fields.set(goal, { at: now, field });
  return field;
}

/** Minutes for a team to reach a case, over the walkable ground and through the crowd as it is now. */
export function travel(team: Team, c: Case): number {
  const ground = groundOf(loadSite());
  const field = fieldFor(c, Date.now());
  if (!ground || !field) return straightMinutes(team, c);
  const minutes = minutesFrom(ground, field, team);
  return Number.isFinite(minutes) ? minutes : straightMinutes(team, c);
}

/** A team on its way to a case: the way in use, when it was last searched, and when the team last moved. */
type Walk = { searched: number; moved: number; kept: Kept; /** The line the team walks, from where it stands to the person. */ line: Point[] };

/**
 * How many times faster than the route's minutes a team walks on the screens.
 * The crowd is sped up too, so a demo does not wait three real minutes
 * for a team to arrive. At 1 the pin keeps the route's own time.
 */
const WALK_SPEED_UP = 4;
/** While the demo story plays, the teams walk faster still, so the story stays short. */
const DEMO_WALK_SPEED_UP = 10;
function walkSpeedUp(): number {
  return (globalThis as { __syloDemo?: unknown }).__syloDemo ? DEMO_WALK_SPEED_UP : WALK_SPEED_UP;
}
/** After a long pause the teams do not try to catch up on all of it. */
const MOST_WALK_MS = 20_000;

/**
 * Brings every team to where it is now: an assigned team walks along its way,
 * a team with its person stands beside them, a free team is at its post.
 * Called whenever a screen asks for the state or a route, so nothing runs
 * while nobody is looking.
 */
export function moveTeams() {
  const site = loadSite();
  const ground = groundOf(site);
  const b = book();
  const now = Date.now();
  const routes = (shelf.__syloRoutes ??= new Map());
  // Forget the ways of cases that no longer have a team on the way.
  for (const id of routes.keys()) {
    if (!b.cases.some((one) => one.id === id && one.status === "assigned")) routes.delete(id);
  }

  for (const team of b.teams) {
    const c = team.case ? b.cases.find((one) => one.id === team.case) : undefined;
    if (!c || team.status === "free") {
      const post = site.places.find((p) => p.id === team.place);
      if (post) Object.assign(team, centre(post));
      continue;
    }
    if (c.status === "with_person") {
      team.x = c.x;
      team.y = c.y;
      continue;
    }
    if (c.status !== "assigned" || !ground) continue;

    const levels = levelsNow();
    // The people on each square: a team walks at the speed of the square it is on, and goes round what is packed.
    const density = densityNow();
    let walk = routes.get(c.id);
    if (!walk || walk.kept.route.team !== team.id) {
      const best = wayFrom(ground, fieldTo(ground, levels, c, density), team);
      if (!best) continue;
      walk = { searched: now, moved: now, kept: keepOrChange(ground, levels, null, best, team, c, now, density), line: pullLine(ground, speeds(ground, levels, density), best, team, c) };
      routes.set(c.id, walk);
    }
    const passed = Math.min(now - walk.moved, MOST_WALK_MS);
    if (passed > 0) {
      const minutes = (passed / 60_000) * walkSpeedUp();
      const step = walkLine(ground, speeds(ground, levels, density), walk.line, minutes);
      team.x = Math.round(step.at.x * 10) / 10;
      team.y = Math.round(step.at.y * 10) / 10;
      walk.line = step.line;
      walk.kept.squares = squaresAhead(ground, walk.kept.squares, step.at);
      walk.moved = now;
    }
  }
}

/** The way for a case's team from where the team is now, kept from one request to the next so it does not flap. */
export function routeOf(team: Team, c: Case): Route {
  const ground = groundOf(loadSite());
  if (!ground) return straightRoute(team, c);
  moveTeams();
  const walk = (shelf.__syloRoutes ??= new Map()).get(c.id);
  if (!walk) return straightRoute(team, c);
  const now = Date.now();
  const levels = levelsNow();
  const density = densityNow();
  if (now - walk.searched >= ROUTE_EVERY_MS) {
    const best = wayFrom(ground, fieldTo(ground, levels, c, density), team);
    if (best) {
      const before = walk.kept.squares;
      walk.kept = keepOrChange(ground, levels, walk.kept, best, team, c, now, density);
      // A new way: its line starts where the team stands, so the pin does not jump.
      if (walk.kept.squares !== before) walk.line = pullLine(ground, speeds(ground, levels, density), walk.kept.squares, team, c);
    }
    walk.searched = now;
  }
  // The search is every five seconds; the line and the minutes follow the team every time.
  const route = describeWay(ground, walk.kept.squares, minutesAlong(ground, levels, walk.kept.squares, density), team, c);
  route.points = walk.line.length > 1 ? walk.line.map((p: Point) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })) : route.points;
  route.changed_because = now < walk.kept.why_until ? walk.kept.route.changed_because : null;
  return route;
}

export function tools(): Tools {
  return {
    now: () => new Date(),
    random: Math.random,
    travel,
    token: () => randomBytes(12).toString("base64url"),
    dotIn: (place) => dotIn(crowd(), place, Math.random),
  };
}
