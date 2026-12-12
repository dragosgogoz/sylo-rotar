// The one Book the server works on. It lives in memory and is saved to
// data/state.json after each change, so a restart keeps the cases.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type Book, type TeamSeed, type Tools, checkTeams, newBook } from "./cases.ts";
import { type Crowd, type SetRow, crowdLevels, dotIn, newCrowd, stepCrowd } from "./crowd.ts";
import {
  type Field, type Kept, fieldTo, groundOf, keepOrChange, minutesFrom, squareOf, straightMinutes, straightRoute, wayFrom,
} from "./route.ts";
import type { Case, Route, Team } from "./shapes.ts";
import { loadSite, usingPlaceholder } from "./site.ts";

// Kept on globalThis so every address, and every reload in development, shares one Book and one Crowd.
const shelf = globalThis as {
  __syloBook?: Book;
  __syloCrowd?: Crowd;
  __syloCrowdAt?: number;
  __syloWarned?: { [placeId: string]: string };
  __syloFields?: Map<number, { at: number; field: Field }>;
  __syloRoutes?: Map<string, { at: number; kept: Kept }>;
};

/** The crowd takes one step a second. After a long pause it does not try to catch up on all of it. */
const STEP_MS = 1000;
const MOST_STEPS_AT_ONCE = 20;

function loadSchedule(): SetRow[] {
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
  // 100 people to a dot. The real site is for 150,000 people; the placeholder is much smaller.
  const dots = usingPlaceholder() ? 600 : 1500;
  return newCrowd(loadSite(), loadSchedule(), { dots, people_per_dot: 100, on_site_share: 0.25 }, Math.random);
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
  const file = path.join(process.cwd(), "data", name);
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
    if (saved.site === start.site && sameTeams && Array.isArray(saved.cases)) return saved;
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
export function reset() {
  shelf.__syloBook = fresh();
  shelf.__syloCrowd = freshCrowd();
  shelf.__syloCrowdAt = Date.now();
  shelf.__syloWarned = {};
  shelf.__syloFields = new Map();
  shelf.__syloRoutes = new Map();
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
  const field = fieldTo(ground, crowdLevels(crowd()), c);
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

/** The way for a case's team, kept from one request to the next so it does not flap. */
export function routeOf(team: Team, c: Case): Route {
  const ground = groundOf(loadSite());
  if (!ground) return straightRoute(team, c);
  const now = Date.now();
  const routes = (shelf.__syloRoutes ??= new Map());
  // Forget the ways of cases that no longer have a team on the way.
  const b = book();
  for (const id of routes.keys()) {
    if (!b.cases.some((one) => one.id === id && one.status === "assigned")) routes.delete(id);
  }
  const known = routes.get(c.id);
  if (known && known.kept.route.team === team.id && now - known.at < ROUTE_EVERY_MS) {
    const route = known.kept.route;
    return now < known.kept.why_until ? route : { ...route, changed_because: null };
  }
  const levels = crowdLevels(crowd());
  const best = wayFrom(ground, fieldTo(ground, levels, c), team);
  if (!best) return straightRoute(team, c);
  const kept = keepOrChange(ground, levels, known ? known.kept : null, best, team, c, now);
  routes.set(c.id, { at: now, kept });
  return kept.route;
}

export function tools(): Tools {
  return {
    now: () => new Date(),
    random: Math.random,
    travel,
    dotIn: (place) => dotIn(crowd(), place, Math.random),
  };
}
