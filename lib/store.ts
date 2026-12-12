// The one Book the server works on. It lives in memory and is saved to
// data/state.json after each change, so a restart keeps the cases.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type Book, type TeamSeed, type Tools, checkTeams, newBook } from "./cases.ts";
import { type Crowd, type SetRow, dotIn, newCrowd, stepCrowd } from "./crowd.ts";
import { travelMinutes } from "./route.ts";
import { loadSite, usingPlaceholder } from "./site.ts";

// Kept on globalThis so every address, and every reload in development, shares one Book and one Crowd.
const shelf = globalThis as {
  __syloBook?: Book;
  __syloCrowd?: Crowd;
  __syloCrowdAt?: number;
  __syloWarned?: { [placeId: string]: string };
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
  save();
}

export function tools(): Tools {
  return {
    now: () => new Date(),
    random: Math.random,
    travel: travelMinutes,
    dotIn: (place) => dotIn(crowd(), place, Math.random),
  };
}
