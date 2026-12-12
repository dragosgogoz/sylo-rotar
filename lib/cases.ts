// Cases and teams: what a tap opens, and the steps a case may take.
// Everything here works on a Book held in memory and touches no file and no
// clock of its own, so it can be tested with fixed inputs. lib/store.ts keeps
// the one real Book and saves it.

import type {
  Case, CaseKind, Colour, FanView, Place, Point, Site, Team, TeamKind,
} from "./shapes.ts";
import { CASE_KINDS, KIND_RULES } from "./shapes.ts";
import { centre, placeAt } from "./site.ts";

/** A request the rules do not allow. The address answers with this status and these words. */
export class Refusal extends Error {
  status: 400 | 404 | 409;
  constructor(status: 400 | 404 | 409, words: string) {
    super(words);
    this.status = status;
  }
}

export type TeamSeed = { id: string; name: string; kind: TeamKind; place: string };

export type LogLine = { at: string; case: string | null; what: string; who: string };

export type Book = {
  /** The name of the site this book belongs to. A saved book for another site is not reused. */
  site: string;
  cases: Case[];
  teams: Team[];
  /** Which case each phone holds. */
  devices: { [device: string]: string };
  log: LogLine[];
  next_case: number;
  next_colour: number;
  /** Where a caller with no location is placed. Set from the control page. */
  caller_zone: string | null;
};

export type Tools = {
  now: () => Date;
  /** A number from 0 up to 1. */
  random: () => number;
  /** Minutes for a team to reach a case. */
  travel: (team: Team, c: Case) => number;
  /** A crowd dot inside a place, if the crowd has one there. */
  dotIn?: (place: Place) => Point | null;
};

const COLOURS: Colour[] = ["green", "blue", "magenta", "orange"];
const TEAM_KINDS: TeamKind[] = ["medic", "security", "steward"];
const KEEP_CLOSED_MINUTES = 10;

/** Problems with a team list, as plain sentences. */
export function checkTeams(site: Site, seeds: unknown): string[] {
  if (!Array.isArray(seeds)) return ["The team file must be a list of teams."];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const t of seeds as TeamSeed[]) {
    const label = `Team "${t?.id ?? "?"}"`;
    if (typeof t?.id !== "string" || t.id === "") problems.push(`${label} has no id.`);
    if (seen.has(t?.id)) problems.push(`${label}: the id is used more than once.`);
    seen.add(t?.id);
    if (typeof t?.name !== "string" || t.name === "") problems.push(`${label} has no name.`);
    if (!TEAM_KINDS.includes(t?.kind)) problems.push(`${label} has an unknown kind "${t?.kind}".`);
    if (!site.places.some((p) => p.id === t?.place)) {
      problems.push(`${label} is posted at "${t?.place}", which is not a place on this site.`);
    }
  }
  return problems;
}

/** A fresh book: no cases, every team free at its post. */
export function newBook(site: Site, seeds: TeamSeed[]): Book {
  return {
    site: site.name,
    cases: [],
    teams: seeds.map((seed) => {
      const post = site.places.find((p) => p.id === seed.place)!;
      const at = centre(post);
      return { id: seed.id, name: seed.name, kind: seed.kind, x: at.x, y: at.y, place: post.id, status: "free", case: null };
    }),
    devices: {},
    log: [],
    next_case: 1,
    next_colour: 0,
    caller_zone: null,
  };
}

function isNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function asObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Refusal(400, "The body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

function write(book: Book, tools: Tools, caseId: string | null, what: string, who: string) {
  book.log.push({ at: tools.now().toISOString(), case: caseId, what, who });
}

function findCase(book: Book, id: string): Case {
  const c = book.cases.find((one) => one.id === id);
  if (!c) throw new Refusal(404, `There is no case "${id}".`);
  return c;
}

/** The place that holds a point, or the closest one if it falls between places. */
function nearestPlace(site: Site, p: Point): Place {
  const holding = placeAt(site, p);
  if (holding) return holding;
  let best = site.places[0];
  let bestGap = Infinity;
  for (const place of site.places) {
    const dx = Math.max(place.x - p.x, 0, p.x - (place.x + place.width));
    const dy = Math.max(place.y - p.y, 0, p.y - (place.y + place.height));
    const gap = Math.hypot(dx, dy);
    if (gap < bestGap) {
      best = place;
      bestGap = gap;
    }
  }
  return best;
}

function pointIn(place: Place, tools: Tools): Point {
  const dot = tools.dotIn?.(place);
  if (dot) return dot;
  // No crowd dot there: anywhere inside, kept off the very edge.
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    x: round(place.x + place.width * (0.1 + 0.8 * tools.random())),
    y: round(place.y + place.height * (0.1 + 0.8 * tools.random())),
  };
}

/** Where callers with no location are placed: the zone set on the control page, or the first arena. */
export function callerZone(book: Book, site: Site): Place {
  return (
    site.places.find((p) => p.id === book.caller_zone) ??
    site.places.find((p) => p.type === "arena") ??
    site.places[0]
  );
}

function nextColour(book: Book): Colour {
  const held = new Set(book.cases.filter((c) => c.status !== "closed").map((c) => c.colour));
  for (let i = 0; i < COLOURS.length; i++) {
    const colour = COLOURS[(book.next_colour + i) % COLOURS.length];
    if (!held.has(colour)) {
      book.next_colour = (book.next_colour + i + 1) % COLOURS.length;
      return colour;
    }
  }
  // All four are in use: carry on round, and colours repeat.
  const colour = COLOURS[book.next_colour % COLOURS.length];
  book.next_colour = (book.next_colour + 1) % COLOURS.length;
  return colour;
}

function roundMinutes(minutes: number): number {
  return Math.round(minutes * 10) / 10;
}

/** For every open case that needs a team: the free team of the right kind that gets there soonest. */
export function refreshSuggestions(book: Book, tools: Tools) {
  for (const c of book.cases) {
    if (c.status !== "open") continue;
    let best: Team | null = null;
    let bestMinutes = Infinity;
    for (const team of book.teams) {
      if (team.status !== "free" || team.kind !== c.team_kind) continue;
      const minutes = tools.travel(team, c);
      if (minutes < bestMinutes) {
        best = team;
        bestMinutes = minutes;
      }
    }
    c.suggested_team = best ? best.id : null;
  }
}

/** A fan's tap. One phone holds one case: a second tap gets the case it already has. */
export function openCase(book: Book, site: Site, input: unknown, tools: Tools): Case {
  const body = asObject(input);
  const kind = body.kind as CaseKind;
  if (!CASE_KINDS.includes(kind)) {
    throw new Refusal(400, `"kind" must be one of: ${CASE_KINDS.join(", ")}.`);
  }
  if (typeof body.device !== "string" || body.device === "") {
    throw new Refusal(400, `"device" must be the random id the page keeps.`);
  }
  const device = body.device;

  const held = book.cases.find((c) => c.id === book.devices[device]);
  if (held && held.status !== "closed") return held;

  const hasX = body.x !== undefined;
  const hasY = body.y !== undefined;
  if (hasX !== hasY) throw new Refusal(400, `Send both "x" and "y", or neither.`);
  if (hasX && (!isNumber(body.x) || !isNumber(body.y))) {
    throw new Refusal(400, `"x" and "y" must be numbers, in metres on the site plan.`);
  }
  if (body.place !== undefined && !site.places.some((p) => p.id === body.place)) {
    throw new Refusal(400, `"${String(body.place)}" is not a place on this site.`);
  }

  let at: Point;
  let place: Place;
  if (hasX) {
    at = { x: body.x as number, y: body.y as number };
    if (at.x < 0 || at.y < 0 || at.x > site.width || at.y > site.height) {
      throw new Refusal(400, "That position is outside the site plan.");
    }
    place = nearestPlace(site, at);
  } else {
    place = site.places.find((p) => p.id === body.place) ?? callerZone(book, site);
    at = pointIn(place, tools);
  }

  const rule = KIND_RULES[kind];
  const c: Case = {
    id: `c-${String(book.next_case).padStart(3, "0")}`,
    kind,
    team_kind: rule.team_kind,
    urgency: rule.urgency,
    x: at.x,
    y: at.y,
    place: place.id,
    note: "",
    colour: nextColour(book),
    blink: rule.blink,
    status: "open",
    suggested_team: null,
    team: null,
    minutes: null,
    opened_at: tools.now().toISOString(),
    assigned_at: null,
    with_person_at: null,
    closed_at: null,
  };
  book.next_case += 1;
  book.cases.push(c);
  book.devices[device] = c.id;
  write(book, tools, c.id, `Opened: ${kind} at ${place.id}`, "fan");
  refreshSuggestions(book, tools);
  return c;
}

/** The hub's choice of team. */
export function assignCase(book: Book, id: string, input: unknown, tools: Tools): Case {
  const c = findCase(book, id);
  const body = asObject(input);
  if (typeof body.team !== "string" || body.team === "") {
    throw new Refusal(400, `"team" must be a team id.`);
  }
  const team = book.teams.find((t) => t.id === body.team);
  if (!team) throw new Refusal(404, `There is no team "${body.team}".`);
  if (c.team_kind === null) {
    throw new Refusal(409, `Case ${c.id} is a report for the hub; no team is sent to it.`);
  }
  if (c.status !== "open") {
    throw new Refusal(409, `Case ${c.id} is already ${c.status.replace("_", " ")}.`);
  }
  if (team.status !== "free") {
    throw new Refusal(409, `${team.name} is busy with case ${team.case}.`);
  }
  if (team.kind !== c.team_kind) {
    throw new Refusal(409, `${team.name} is a ${team.kind} team; case ${c.id} needs a ${c.team_kind} team.`);
  }

  c.status = "assigned";
  c.team = team.id;
  c.minutes = roundMinutes(tools.travel(team, c));
  c.assigned_at = tools.now().toISOString();
  team.status = "busy";
  team.case = c.id;
  write(book, tools, c.id, `Assigned to ${team.id}, ${c.minutes} minutes away`, "hub");
  refreshSuggestions(book, tools);
  return c;
}

/** The team's step ("with the person", "closed"), or the hub closing a case. */
export function stepCase(book: Book, id: string, input: unknown, tools: Tools): Case {
  const c = findCase(book, id);
  const body = asObject(input);
  if (body.status !== "with_person" && body.status !== "closed") {
    throw new Refusal(400, `"status" must be "with_person" or "closed".`);
  }
  if (body.note !== undefined && typeof body.note !== "string") {
    throw new Refusal(400, `"note" must be text.`);
  }
  const who = c.team ?? "hub";
  const note = (body.note as string | undefined)?.trim() ?? "";
  const now = tools.now().toISOString();

  if (body.status === "with_person") {
    if (c.status !== "assigned") {
      throw new Refusal(409, `Case ${c.id} is ${c.status.replace("_", " ")}; only an assigned case can become "with the person".`);
    }
    c.status = "with_person";
    c.with_person_at = now;
    c.minutes = 0;
    write(book, tools, c.id, "With the person", who);
  } else {
    if (c.status === "closed") throw new Refusal(409, `Case ${c.id} is already closed.`);
    c.status = "closed";
    c.closed_at = now;
    c.suggested_team = null;
    const team = book.teams.find((t) => t.id === c.team);
    if (team) {
      team.status = "free";
      team.case = null;
    }
    write(book, tools, c.id, note ? `Closed: ${note}` : "Closed", who);
  }
  if (note) {
    const line = `${who === "hub" ? "Hub" : "Team"}: ${note}`;
    c.note = c.note ? `${c.note} | ${line}` : line;
  }
  refreshSuggestions(book, tools);
  return c;
}

/** The fan allows or stops the blinking. */
export function blinkCase(book: Book, id: string, input: unknown, tools: Tools): Case {
  const c = findCase(book, id);
  const body = asObject(input);
  if (typeof body.on !== "boolean") throw new Refusal(400, `"on" must be true or false.`);
  if (c.status === "closed") throw new Refusal(409, `Case ${c.id} is closed.`);
  if (c.blink !== body.on) {
    c.blink = body.on;
    write(book, tools, c.id, body.on ? "Blinking allowed" : "Blinking stopped", "fan");
  }
  return c;
}

/** The cases the hub and the teams see: all that are not closed, and those closed in the last ten minutes. */
export function visibleCases(book: Book, tools: Tools): Case[] {
  const cutoff = tools.now().getTime() - KEEP_CLOSED_MINUTES * 60 * 1000;
  return book.cases.filter((c) => c.status !== "closed" || new Date(c.closed_at!).getTime() >= cutoff);
}

function message(c: Case): string {
  switch (c.status) {
    case "open":
      return c.team_kind ? "We have your call. A team is being sent." : "Thank you. The control room has your report.";
    case "assigned": {
      const whole = Math.max(1, Math.round(c.minutes ?? 1));
      const away = `A ${c.team_kind} team is ${whole} minute${whole === 1 ? "" : "s"} away. Stay where you are.`;
      return c.blink ? `${away} Hold your phone up.` : away;
    }
    case "with_person":
      return "The team is with you.";
    case "closed":
      return "This call is closed. Scan again if you need help.";
  }
}

/** What the fan's page shows for one case. */
export function fanView(book: Book, id: string): FanView {
  const c = findCase(book, id);
  const team = book.teams.find((t) => t.id === c.team);
  return { case: c, team_name: team ? team.name : null, message: message(c) };
}

/** The control page sets where callers with no location are placed. */
export function setCallerZone(book: Book, site: Site, placeId: string, tools: Tools) {
  if (!site.places.some((p) => p.id === placeId)) {
    throw new Refusal(400, `"${placeId}" is not a place on this site.`);
  }
  book.caller_zone = placeId;
  write(book, tools, null, `Caller zone set to ${placeId}`, "control");
}
