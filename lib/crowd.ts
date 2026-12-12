// The simulated crowd. Dots walk the public paths to a goal; each dot stands
// for a group of people. It is a picture of a crowd for the demo, not a model
// of how real crowds move: dots do not slow down or push each other, and they
// walk faster than people do so an arena fills in about a minute.
//
// Everything works on a Crowd held in memory, with the randomness passed in,
// so it can be tested with fixed inputs. lib/store.ts keeps the one real Crowd.

import { Refusal } from "./cases.ts";
import { countByPlace, levelsFrom } from "./density.ts";
import type { Level, Place, Point, Site } from "./shapes.ts";
import { area, centre } from "./site.ts";

export type SetRow = {
  artist: string;
  stage: string;
  set_start: string;
  set_end: string;
  expected_crowd: number;
};

export type Dot = {
  x: number;
  y: number;
  /** The last place on the path network the dot reached. */
  at: string;
  /** The place it is walking to, and the point inside it. */
  goal: string;
  gx: number;
  gy: number;
  /** Where it walks within a place it passes through, from -1 to 1 each way, so dots do not form one line. */
  ox: number;
  oy: number;
  /** Not on the site. Away dots are not shown and not counted. */
  away: boolean;
  /** Walking to an entrance to leave. */
  leaving: boolean;
  /** The stage whose set it is watching. */
  attending: string | null;
  /** Steps it stays put before it may wander again. */
  hold: number;
  pace: number;
};

export type Crowd = {
  site: Site;
  dots: Dot[];
  people_per_dot: number;
  /** Metres a dot walks in one step. */
  speed: number;
  schedule: SetRow[];
  /** The set that is on at each stage. */
  playing: { [stage: string]: SetRow };
  /** Which set of the schedule comes next at each stage. */
  next_set: { [stage: string]: number };
  /** For each pair of places, the next place to walk to. */
  hops: { [from: string]: { [to: string]: string } };
  /** Places the public can walk to. */
  open: string[];
  entrances: string[];
  /** The counts of the last few steps, to steady the levels. */
  recent: { [placeId: string]: number }[];
  steps: number;
};

export type CrowdOptions = {
  dots: number;
  people_per_dot: number;
  /** The share of dots on the site before any set starts. */
  on_site_share: number;
};

type Random = () => number;

const STEPS_TO_CROSS_THE_SITE = 60;
const STEADY_OVER_STEPS = 5;
const WANDER_CHANCE = 0.008;
const SURGE_HOLD_STEPS = 90;
const SURGE_DENSITY = 4.6;
/** People per m² a set fills its zones to: the zones beside the stage first, then the next ring, and so on. */
const SET_DENSITY = [4.25, 2.7, 1.2, 0.6];
/** How much of a place idle people take up, by its type. Types not listed draw nobody. */
const IDLE_PULL: { [type: string]: number } = {
  food: 1.5,
  service: 1,
  junction: 0.25,
  entrance: 0.3,
  arena: 0.15,
};

function placeOf(crowd: Crowd, id: string): Place {
  return crowd.site.places.find((p) => p.id === id)!;
}

function pointInside(place: Place, random: Random): Point {
  return {
    x: place.x + place.width * (0.05 + 0.9 * random()),
    y: place.y + place.height * (0.05 + 0.9 * random()),
  };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** For every pair of places the public can walk between: the next place on the shortest way. */
function buildHops(site: Site): { hops: Crowd["hops"]; open: string[] } {
  const next: { [id: string]: { to: string; metres: number }[] } = {};
  const byId = new Map(site.places.map((p) => [p.id, p]));
  for (const path of site.paths) {
    if (path.use === "service") continue;
    const a = byId.get(path.from);
    const b = byId.get(path.to);
    if (!a || !b) continue;
    const metres = distance(centre(a), centre(b));
    (next[a.id] ??= []).push({ to: b.id, metres });
    (next[b.id] ??= []).push({ to: a.id, metres });
  }
  const open = Object.keys(next);
  const hops: Crowd["hops"] = {};
  for (const id of open) hops[id] = {};

  // From each goal outward: the place a walker came from is the next step toward the goal.
  for (const goal of open) {
    const best: { [id: string]: number } = { [goal]: 0 };
    const todo = new Set(open);
    while (todo.size > 0) {
      let here: string | null = null;
      for (const id of todo) {
        if (best[id] !== undefined && (here === null || best[id] < best[here])) here = id;
      }
      if (here === null) break;
      todo.delete(here);
      for (const edge of next[here]) {
        const total = best[here] + edge.metres;
        if (best[edge.to] === undefined || total < best[edge.to]) {
          best[edge.to] = total;
          hops[edge.to][goal] = here;
        }
      }
    }
  }
  return { hops, open };
}

/**
 * The arena zones of a stage, with how many zones away from the stage each is.
 * The zones joined to the stage by a path are ring 0. If none is, the arena
 * nearest the stage is. The rest are reached arena to arena.
 */
export function stageZones(site: Site, stageId: string): { place: Place; ring: number }[] {
  const stage = site.places.find((p) => p.id === stageId);
  if (!stage) return [];
  const arenas = new Map(site.places.filter((p) => p.type === "arena").map((p) => [p.id, p]));
  const joined = (id: string) =>
    site.paths
      .filter((path) => path.from === id || path.to === id)
      .map((path) => (path.from === id ? path.to : path.from))
      .filter((other) => arenas.has(other));

  let ring0 = joined(stageId);
  if (ring0.length === 0 && arenas.size > 0) {
    const nearest = [...arenas.values()].sort(
      (a, b) => distance(centre(a), centre(stage)) - distance(centre(b), centre(stage)),
    )[0];
    ring0 = [nearest.id];
  }
  const ringOf = new Map<string, number>();
  let edge = [...new Set(ring0)];
  for (const id of edge) ringOf.set(id, 0);
  for (let ring = 1; edge.length > 0; ring++) {
    const further: string[] = [];
    for (const id of edge) {
      for (const other of joined(id)) {
        if (!ringOf.has(other)) {
          ringOf.set(other, ring);
          further.push(other);
        }
      }
    }
    edge = further;
  }
  return [...ringOf.entries()].map(([id, ring]) => ({ place: arenas.get(id)!, ring }));
}

/** A place for an idle dot to go, drawn by size and type. */
function idleGoal(crowd: Crowd, random: Random, avoid: Set<string> = new Set()): Place {
  let total = 0;
  const pulls: [Place, number][] = [];
  for (const id of crowd.open) {
    if (avoid.has(id)) continue;
    const place = placeOf(crowd, id);
    const pull = (IDLE_PULL[place.type] ?? 0) * area(place);
    if (pull > 0) {
      pulls.push([place, pull]);
      total += pull;
    }
  }
  if (pulls.length === 0) return placeOf(crowd, crowd.open[0]);
  let pick = random() * total;
  for (const [place, pull] of pulls) {
    pick -= pull;
    if (pick <= 0) return place;
  }
  return pulls[pulls.length - 1][0];
}

function sendTo(dot: Dot, place: Place, point: Point) {
  dot.goal = place.id;
  dot.gx = point.x;
  dot.gy = point.y;
}

function comeIn(crowd: Crowd, dot: Dot, random: Random) {
  const entrance = placeOf(crowd, crowd.entrances[Math.floor(random() * crowd.entrances.length)]);
  const start = pointInside(entrance, random);
  dot.away = false;
  dot.leaving = false;
  dot.x = start.x;
  dot.y = start.y;
  dot.at = entrance.id;
}

function shuffle<T>(list: T[], random: Random): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function remember(crowd: Crowd) {
  crowd.recent.push(countByPlace(crowd.site, crowd.dots.filter((d) => !d.away)));
  if (crowd.recent.length > STEADY_OVER_STEPS) crowd.recent.shift();
}

export function newCrowd(site: Site, schedule: SetRow[], options: CrowdOptions, random: Random): Crowd {
  const { hops, open } = buildHops(site);
  if (open.length === 0) throw new Error("The site has no public or emergency paths, so a crowd has nowhere to walk.");
  let entrances = site.places.filter((p) => p.type === "entrance" && open.includes(p.id)).map((p) => p.id);
  if (entrances.length === 0) entrances = [open[0]];

  const crowd: Crowd = {
    site,
    dots: [],
    people_per_dot: options.people_per_dot,
    speed: Math.max(site.width, site.height) / STEPS_TO_CROSS_THE_SITE,
    schedule,
    playing: {},
    next_set: {},
    hops,
    open,
    entrances,
    recent: [],
    steps: 0,
  };

  const onSite = Math.round(options.dots * options.on_site_share);
  for (let i = 0; i < options.dots; i++) {
    const place = idleGoal(crowd, random);
    const at = pointInside(place, random);
    crowd.dots.push({
      x: at.x, y: at.y, at: place.id, goal: place.id, gx: at.x, gy: at.y,
      ox: random() * 2 - 1, oy: random() * 2 - 1,
      away: i >= onSite, leaving: false, attending: null, hold: 0,
      pace: 0.8 + 0.4 * random(),
    });
  }
  remember(crowd);
  return crowd;
}

/** One step: every dot on the site walks toward its goal. */
export function stepCrowd(crowd: Crowd, random: Random) {
  for (const dot of crowd.dots) {
    if (dot.away) continue;
    if (dot.hold > 0) dot.hold -= 1;

    // Where to walk now: the next place on the way, or the goal point itself.
    let target: Point = { x: dot.gx, y: dot.gy };
    let reaching = dot.goal;
    if (dot.at !== dot.goal) {
      const next = crowd.hops[dot.at]?.[dot.goal];
      if (next === undefined) {
        dot.at = dot.goal; // no public way: do not leave the dot stuck
      } else if (next !== dot.goal) {
        const via = placeOf(crowd, next);
        const mid = centre(via);
        target = { x: mid.x + dot.ox * via.width * 0.3, y: mid.y + dot.oy * via.height * 0.3 };
        reaching = next;
      }
    }

    const left = distance(dot, target);
    const stride = crowd.speed * dot.pace * (0.7 + 0.6 * random());
    if (left > stride) {
      dot.x += ((target.x - dot.x) / left) * stride;
      dot.y += ((target.y - dot.y) / left) * stride;
      continue;
    }
    dot.x = target.x;
    dot.y = target.y;
    if (dot.at !== dot.goal) {
      dot.at = reaching;
      continue;
    }

    // Standing at the goal.
    if (dot.leaving) {
      dot.away = true;
      dot.leaving = false;
      continue;
    }
    if (dot.attending === null && dot.hold === 0 && random() < WANDER_CHANCE) {
      const place = idleGoal(crowd, random);
      sendTo(dot, place, pointInside(place, random));
    }
  }
  crowd.steps += 1;
  remember(crowd);
}

/**
 * A set starts: its expected crowd heads for the stage's arena zones, filling
 * the zones beside the stage first. People already on the site go first, then
 * more arrive through the entrances.
 */
export function setStarts(crowd: Crowd, stageId: string, random: Random): SetRow {
  const stage = crowd.site.places.find((p) => p.id === stageId);
  if (!stage || stage.type !== "stage") throw new Refusal(400, `"${stageId}" is not a stage on this site.`);
  const zones = stageZones(crowd.site, stageId)
    .filter((z) => crowd.open.includes(z.place.id))
    .sort((a, b) => a.ring - b.ring);
  if (zones.length === 0) throw new Refusal(400, `The stage "${stageId}" has no arena the public can walk to.`);
  const sets = crowd.schedule.filter((row) => row.stage === stageId);
  if (sets.length === 0) throw new Refusal(400, `The schedule has no set on "${stageId}".`);

  const index = crowd.next_set[stageId] ?? 0;
  const set = sets[index % sets.length];
  crowd.next_set[stageId] = index + 1;
  crowd.playing[stageId] = set;

  // Anyone still watching the last set here is counted again for this one.
  for (const dot of crowd.dots) if (dot.attending === stageId) dot.attending = null;

  const wanted = Math.min(Math.round(set.expected_crowd / crowd.people_per_dot), crowd.dots.length);
  const free = (d: Dot) => d.attending === null && !d.leaving;
  const here = shuffle(crowd.dots.filter((d) => !d.away && free(d)), random);
  const outside = crowd.dots.filter((d) => d.away && free(d));
  const going = [...here.slice(0, Math.ceil(here.length * 0.7)), ...outside].slice(0, wanted);

  // Ring by ring from the stage outward. Within a ring the zones fill side by side.
  const stageMiddle = centre(stage);
  const room = zones.map((z) =>
    Math.round((area(z.place) * SET_DENSITY[Math.min(z.ring, SET_DENSITY.length - 1)]) / crowd.people_per_dot),
  );
  const size = [...room];
  for (const dot of going) {
    const ring = zones.find((z, i) => room[i] > 0)?.ring ?? zones[zones.length - 1].ring;
    let pick = -1;
    for (let i = 0; i < zones.length; i++) {
      if (zones[i].ring !== ring) continue;
      if (pick === -1 || room[i] / size[i] > room[pick] / size[pick]) pick = i;
    }
    room[pick] -= 1;
    if (dot.away) comeIn(crowd, dot, random);
    // Denser toward the stage: of two points, take the one nearer to it.
    const place = zones[pick].place;
    const a = pointInside(place, random);
    const b = pointInside(place, random);
    sendTo(dot, place, distance(a, stageMiddle) < distance(b, stageMiddle) ? a : b);
    dot.attending = stageId;
    dot.hold = 0;
  }
  return set;
}

/** A set ends: half of its crowd spreads over the site, half leaves. */
export function setEnds(crowd: Crowd, stageId: string, random: Random) {
  const stage = crowd.site.places.find((p) => p.id === stageId);
  if (!stage || stage.type !== "stage") throw new Refusal(400, `"${stageId}" is not a stage on this site.`);
  delete crowd.playing[stageId];
  const avoid = new Set(stageZones(crowd.site, stageId).map((z) => z.place.id));
  for (const dot of crowd.dots) {
    if (dot.attending !== stageId) continue;
    dot.attending = null;
    if (random() < 0.5) {
      const place = idleGoal(crowd, random, avoid);
      sendTo(dot, place, pointInside(place, random));
    } else {
      const exit = placeOf(crowd, crowd.entrances[Math.floor(random() * crowd.entrances.length)]);
      sendTo(dot, exit, pointInside(exit, random));
      dot.leaving = true;
    }
  }
}

/** A surge: the dots nearest a place press into it until it is packed, and stay a while. */
export function surge(crowd: Crowd, placeId: string, random: Random) {
  const place = crowd.site.places.find((p) => p.id === placeId);
  if (!place) throw new Refusal(400, `"${placeId}" is not a place on this site.`);
  if (!crowd.open.includes(placeId)) throw new Refusal(400, `The public cannot walk to "${placeId}".`);

  const already = crowd.dots.filter((d) => !d.away && d.goal === placeId).length;
  const need = Math.ceil((area(place) * SURGE_DENSITY) / crowd.people_per_dot) - already;
  const middle = centre(place);
  const near = crowd.dots
    .filter((d) => !d.away && !d.leaving && d.goal !== placeId)
    .sort((a, b) => distance(a, middle) - distance(b, middle));
  for (const dot of near.slice(0, Math.max(0, need))) {
    sendTo(dot, place, pointInside(place, random));
    dot.attending = null;
    dot.hold = SURGE_HOLD_STEPS;
  }
}

/** The dots to draw: those on the site, to a tenth of a metre. */
export function visibleDots(crowd: Crowd): Point[] {
  const dots: Point[] = [];
  for (const d of crowd.dots) {
    if (!d.away) dots.push({ x: Math.round(d.x * 10) / 10, y: Math.round(d.y * 10) / 10 });
  }
  return dots;
}

/** The level of every place, steadied over the last few steps so small places do not flicker. */
export function crowdLevels(crowd: Crowd): { [placeId: string]: Level } {
  const average: { [placeId: string]: number } = {};
  for (const place of crowd.site.places) {
    let sum = 0;
    for (const counts of crowd.recent) sum += counts[place.id] ?? 0;
    average[place.id] = crowd.recent.length > 0 ? sum / crowd.recent.length : 0;
  }
  return levelsFrom(crowd.site, average, crowd.people_per_dot);
}

/** A dot standing in a place, for putting a caller in the crowd. */
export function dotIn(crowd: Crowd, place: Place, random: Random): Point | null {
  const inside = crowd.dots.filter(
    (d) => !d.away && d.x >= place.x && d.x <= place.x + place.width && d.y >= place.y && d.y <= place.y + place.height,
  );
  if (inside.length === 0) return null;
  const dot = inside[Math.floor(random() * inside.length)];
  return { x: Math.round(dot.x * 10) / 10, y: Math.round(dot.y * 10) / 10 };
}
