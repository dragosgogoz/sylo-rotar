// The one Book the server works on. It lives in memory and is saved to
// data/state.json after each change, so a restart keeps the cases.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type Book, type TeamSeed, type Tools, checkTeams, newBook } from "./cases.ts";
import { travelMinutes } from "./route.ts";
import { loadSite, usingPlaceholder } from "./site.ts";

// Kept on globalThis so every address, and every reload in development, shares one Book.
const shelf = globalThis as { __syloBook?: Book };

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

/** No cases, every team free at its post. */
export function reset() {
  shelf.__syloBook = fresh();
  save();
}

export function tools(): Tools {
  return {
    now: () => new Date(),
    random: Math.random,
    travel: travelMinutes,
  };
}
