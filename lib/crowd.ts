// The simulated crowd: how many people stand on each 10 m square of the ground.
//
// People are not followed one by one. Each square holds a number of people,
// and once a second some of them step to a neighbouring square. Who steps
// where follows a few rules taken from how crowds are seen to behave:
//
// - Most people stand. Only those with somewhere to go walk: to a stage when a
//   set starts, to food, water or another stage between sets, to an entrance
//   when they leave.
// - A walker takes the shortest way over ground the public may use, so flows
//   squeeze where that ground is narrow.
// - Walking slows as the crowd thickens, and nobody steps onto a square that
//   is full (about 5.5 people per square metre).
// - People in front of a stage press forward until it is too tight for them,
//   so the front fills first and is the densest, and the back stays looser.
// - New people come in through the entrances in waves.
//
// It is still a picture for the demo, not a measured model: walkers move about
// eight times faster than real people so an arena fills in a few minutes, and nobody
// falls, pushes or panics.
//
// Everything works on a Crowd held in memory, with the randomness passed in,
// so it can be tested with fixed inputs. lib/store.ts keeps the one real Crowd.

import { Refusal } from "./cases.ts";
import { levelOf } from "./density.ts";
import { packPeople } from "./pack.ts";
import { type Ground, groundFrom, groundOf } from "./route.ts";
import type { CrowdState, Level, Place, Point, Site } from "./shapes.ts";
import { centre } from "./site.ts";

export type SetRow = {
  artist: string;
  stage: string;
  set_start: string;
  set_end: string;
  expected_crowd: number;
};

export type CrowdOptions = {
  /** Everyone with a ticket: on the site or still outside. */
  people: number;
  /** The share of them on the site at the start. */
  on_site_share: number;
};

type Random = () => number;

/** People who share one aim. Each has its own count on every square. */
type Layer = {
  kind: "stand" | "trip" | "stage" | "leave" | "surge";
  /** The stage or the place it is about; a number for a trip. */
  id: string;
  people: Float64Array;
  /** The squares these people want to reach. */
  goals: number[];
  /** Metres from each square to the nearest of them, longer through a crowd. */
  far: Float32Array;
  /** How strongly they walk towards it. 0: they stay where they are. */
  pull: number;
  /** How much a tight crowd puts them off. Low: they accept being packed. */
  dislike: number;
  /** People per square metre they do not mind at all. */
  ease: number;
  /** Still outside, on their way in. */
  arriving: number;
  /** A surge ends at this step. */
  until: number;
};

export type Crowd = {
  site: Site;
  ground: Ground;
  schedule: SetRow[];
  /** Everyone with a ticket. */
  capacity: number;
  /** Those not on the site. */
  outside: number;
  layers: Layer[];
  /** People on each square, all layers together. */
  total: Float64Array;
  /** The squares the public may stand on. */
  open: Int32Array;
  /** For each square its eight neighbours the public can step to, or -1. */
  near: Int32Array;
  /** For each place (as in site.places) its public squares. */
  squares: number[][];
  entrances: number[];
  playing: { [stage: string]: SetRow };
  next_set: { [stage: string]: number };
  step: number;
  /** People per square metre in each place, for the last few steps. */
  recent: Float32Array[];
  scratch: Float64Array;
};

/** People per square metre at which a square is full. */
export const CAP = 5.5;
/** On open ground, the share of a square's walkers that reach the next square in a step: all of them, 10 m a second. */
const MOVE = 1;
const STEADY_OVER_STEPS = 5;
const SURGE_HOLD_STEPS = 150;
const SURGE_DENSITY = 4.7;
/** A walker counts a metre through a crowd as longer: this much more for each person per square metre. */
const THICK_COUNTS = 0.5;
/** Walkers look again for the best way this often, in steps. */
const LOOK_EVERY = 10;
/** A new trip starts this often, in steps, and there are this many at once. */
const TRIP_EVERY = 10;
const TRIPS = 6;
/** At least this share of everyone stays free of any stage. */
const KEEP_IDLE = 0.08;
/** Most people a step through all entrances together, at the top of a wave, and the length of a wave. */
const ENTER_RATE = 1800;
const WAVE_STEPS = 45;
/** The share of the people standing in an entrance, on their way out, who are gone a step later. */
const EXIT_SHARE = 0.4;
/** After a stage's last set of the night this share goes home; after an earlier one, this share. */
const LEAVE_AFTER_LAST = 0.5;
const LEAVE_AFTER_SET = 0.1;

/** Where people stand at the start, by the type of place: people per square metre against open ground. */
const IDLE_PULL: { [type: string]: number } = { food: 1.5, service: 1, junction: 0.3, entrance: 0.3, arena: 0.15 };
/** What a trip is for, how likely it is, and the share of the standing people who take it. */
const TRIP_KINDS: { what: "food" | "service" | "junction" | "arena"; chance: number; share: number }[] = [
  { what: "food", chance: 0.4, share: 0.07 },
  { what: "service", chance: 0.3, share: 0.05 },
  { what: "arena", chance: 0.2, share: 0.04 },
  { what: "junction", chance: 0.1, share: 0.03 },
];

const PUBLIC_TYPES = new Set(["arena", "junction", "food", "service", "entrance"]);

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * The zones in front of a stage, each with how far back it is: 0 for the
 * arenas joined to the stage by a path (or the nearest arena if none is), 1
 * for the arenas joined to those, and so on.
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

/** A site with no walkable layer: every square is open, except those of places the public may not enter. */
function plainGround(site: Site): Ground {
  const cell = 10;
  const cols = Math.max(1, Math.ceil(site.width / cell));
  const rows = Math.max(1, Math.ceil(site.height / cell));
  const all = groundFrom(site, { cell, cols, rows, key: {}, grid: new Array(rows).fill(".".repeat(cols)) })!;
  let kind = "";
  for (let square = 0; square < cols * rows; square++) {
    const held = all.holder[square];
    kind += held >= 0 && !PUBLIC_TYPES.has(site.places[held].type) ? "s" : ".";
  }
  return { ...all, kind };
}

function squareMetres(crowd: Crowd): number {
  return crowd.ground.cell * crowd.ground.cell;
}

// The eight neighbours: column step, row step. The first four are the straight ones.
const STEPS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * Metres from every public square to the nearest of the goal squares, walking
 * only over public ground. Ground with a crowd on it counts as longer, the
 * thicker the longer, so walkers go round a jam when there is another way. A
 * square with no way there gets a distance past the furthest one, so the
 * people on it simply stay.
 */
function farFrom(crowd: Crowd, goals: number[]): Float32Array {
  const { cell } = crowd.ground;
  const size = crowd.total.length;
  const perMetre = THICK_COUNTS / (cell * cell);
  const full = CAP * cell * cell;
  const far = new Float32Array(size).fill(Infinity);
  const done = new Uint8Array(size);
  const heapFar: number[] = [];
  const heapSquare: number[] = [];
  const push = (metres: number, square: number) => {
    let i = heapFar.length;
    heapFar.push(metres);
    heapSquare.push(square);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heapFar[up] <= metres) break;
      heapFar[i] = heapFar[up];
      heapSquare[i] = heapSquare[up];
      i = up;
    }
    heapFar[i] = metres;
    heapSquare[i] = square;
  };
  const pop = (): number => {
    const top = heapSquare[0];
    const metres = heapFar.pop()!;
    const square = heapSquare.pop()!;
    const length = heapFar.length;
    if (length > 0) {
      let i = 0;
      for (;;) {
        let down = 2 * i + 1;
        if (down >= length) break;
        if (down + 1 < length && heapFar[down + 1] < heapFar[down]) down += 1;
        if (heapFar[down] >= metres) break;
        heapFar[i] = heapFar[down];
        heapSquare[i] = heapSquare[down];
        i = down;
      }
      heapFar[i] = metres;
      heapSquare[i] = square;
    }
    return top;
  };
  for (const goal of goals) {
    far[goal] = 0;
    push(0, goal);
  }
  let furthest = 0;
  while (heapFar.length > 0) {
    const at = pop();
    if (done[at]) continue;
    done[at] = 1;
    furthest = far[at];
    for (let j = 0; j < 8; j++) {
      const to = crowd.near[at * 8 + j];
      if (to < 0 || done[to]) continue;
      const thick = 1 + perMetre * Math.min(full, (crowd.total[at] + crowd.total[to]) / 2);
      const metres = far[at] + (j < 4 ? cell : cell * Math.SQRT2) * thick;
      if (metres < far[to]) {
        far[to] = metres;
        push(metres, to);
      }
    }
  }
  const lost = furthest + 1000;
  for (let i = 0; i < crowd.open.length; i++) {
    if (!done[crowd.open[i]]) far[crowd.open[i]] = lost;
  }
  return far;
}

function newLayer(crowd: Crowd, kind: Layer["kind"], id: string, goals: number[]): Layer {
  const size = crowd.total.length;
  const layer: Layer = {
    kind, id, goals, people: new Float64Array(size), far: new Float32Array(size), pull: 1, dislike: 25, ease: 0, arriving: 0, until: 0,
  };
  if (kind === "stand") {
    // Standing people stay put, and only shuffle apart when it gets tight around them.
    layer.pull = 0;
    layer.dislike = 30;
    layer.ease = 1.5;
  } else {
    layer.far = farFrom(crowd, goals);
    // An audience accepts a tight crowd to be near the stage; someone fetching a drink does not.
    if (kind === "stage") layer.dislike = 7;
    if (kind === "leave") layer.dislike = 8;
    if (kind === "surge") {
      layer.pull = 4;
      layer.dislike = 1.5;
    }
  }
  return layer;
}

function layerOf(crowd: Crowd, kind: Layer["kind"], id: string): Layer | undefined {
  return crowd.layers.find((l) => l.kind === kind && l.id === id);
}

function sum(people: Float64Array): number {
  let n = 0;
  for (let i = 0; i < people.length; i++) n += people[i];
  return n;
}

/** Moves a share of one layer's people into another, square by square, without anyone changing square. */
function turn(from: Layer, to: Layer, share: number, only?: (square: number) => boolean) {
  if (share <= 0 || from === to) return;
  for (let i = 0; i < from.people.length; i++) {
    const have = from.people[i];
    if (have === 0 || (only && !only(i))) continue;
    const some = have * Math.min(1, share);
    from.people[i] -= some;
    to.people[i] += some;
  }
}

/** The squares of a stage's zones that are nearest the stage: the front row. */
function frontOf(crowd: Crowd, stageId: string): number[] {
  const stage = crowd.site.places.find((p) => p.id === stageId)!;
  const { cell, cols } = crowd.ground;
  const gap = (square: number) => {
    const x = ((square % cols) + 0.5) * cell;
    const y = (Math.floor(square / cols) + 0.5) * cell;
    const dx = Math.max(stage.x - x, 0, x - (stage.x + stage.width));
    const dy = Math.max(stage.y - y, 0, y - (stage.y + stage.height));
    return Math.hypot(dx, dy);
  };
  const zones = stageZones(crowd.site, stageId);
  const front = zones.filter((z) => z.ring === 0);
  const squares = (front.length > 0 ? front : zones).flatMap((z) => crowd.squares[crowd.site.places.indexOf(z.place)]);
  if (squares.length === 0) return [];
  const nearest = Math.min(...squares.map(gap));
  return squares.filter((s) => gap(s) <= nearest + cell * 0.75);
}

function remember(crowd: Crowd) {
  const metres = squareMetres(crowd);
  const now = new Float32Array(crowd.site.places.length);
  for (let p = 0; p < now.length; p++) {
    const squares = crowd.squares[p];
    let people = 0;
    for (const square of squares) people += crowd.total[square];
    now[p] = squares.length > 0 ? people / (squares.length * metres) : 0;
  }
  crowd.recent.push(now);
  if (crowd.recent.length > STEADY_OVER_STEPS) crowd.recent.shift();
}

export function newCrowd(site: Site, schedule: SetRow[], options: CrowdOptions, random: Random): Crowd {
  const ground = groundOf(site) ?? plainGround(site);
  const { cols, rows, cell } = ground;
  const size = cols * rows;
  const isOpen = (square: number) => ground.kind[square] === "." || ground.kind[square] === "e";

  const open: number[] = [];
  const near = new Int32Array(size * 8).fill(-1);
  for (let square = 0; square < size; square++) {
    if (!isOpen(square)) continue;
    open.push(square);
    const col = square % cols;
    const row = (square - col) / cols;
    STEPS.forEach(([dc, dr], j) => {
      const c = col + dc;
      const r = row + dr;
      if (c < 0 || r < 0 || c >= cols || r >= rows || !isOpen(r * cols + c)) return;
      // Not across the corner of ground the public may not use.
      if (dc !== 0 && dr !== 0 && (!isOpen(row * cols + c) || !isOpen(r * cols + col))) return;
      near[square * 8 + j] = r * cols + c;
    });
  }

  const squares: number[][] = site.places.map(() => []);
  for (const square of open) {
    if (ground.holder[square] >= 0) squares[ground.holder[square]].push(square);
  }
  // A place too small to hold the middle of a square has the square under its own middle.
  site.places.forEach((place, p) => {
    if (squares[p].length > 0 || !PUBLIC_TYPES.has(place.type)) return;
    const at = centre(place);
    const square = Math.min(rows - 1, Math.floor(at.y / cell)) * cols + Math.min(cols - 1, Math.floor(at.x / cell));
    if (isOpen(square)) squares[p].push(square);
  });

  const crowd: Crowd = {
    site, ground, schedule,
    capacity: Math.max(0, Math.round(options.people)),
    outside: 0,
    layers: [],
    total: new Float64Array(size),
    open: Int32Array.from(open),
    near, squares,
    entrances: site.places.flatMap((place, p) => (place.type === "entrance" ? squares[p] : [])),
    playing: {},
    next_set: {},
    step: 0,
    recent: [],
    scratch: new Float64Array(size),
  };

  const stand = newLayer(crowd, "stand", "", []);
  crowd.layers.push(stand);
  for (let i = 0; i < TRIPS; i++) crowd.layers.push(newLayer(crowd, "trip", String(i), []));
  for (const place of site.places) {
    if (place.type === "stage" && stageZones(site, place.id).length > 0) {
      crowd.layers.push(newLayer(crowd, "stage", place.id, frontOf(crowd, place.id)));
    }
  }
  crowd.layers.push(newLayer(crowd, "leave", "", crowd.entrances));

  // The people on the site at the start stand where people like to be, never tighter than is easy.
  const metres = cell * cell;
  let left = open.length > 0 ? Math.round(crowd.capacity * Math.min(1, Math.max(0, options.on_site_share))) : 0;
  crowd.outside = crowd.capacity - left;
  const weight = open.map((square) => {
    const held = ground.holder[square];
    return (held >= 0 ? (IDLE_PULL[site.places[held].type] ?? 0.05) : 0.05) * (0.6 + 0.8 * random());
  });
  for (let round = 0; round < 6 && left > 0.5; round++) {
    let all = 0;
    open.forEach((square, i) => {
      if (stand.people[square] < stand.ease * metres) all += weight[i];
    });
    if (all === 0) break;
    const share = left / all;
    open.forEach((square, i) => {
      const room = stand.ease * metres - stand.people[square];
      if (room <= 0) return;
      const some = Math.min(room, weight[i] * share);
      stand.people[square] += some;
      left -= some;
    });
  }
  // If the site is too small for them at that ease, the rest stand tighter, up to full.
  for (let i = 0; i < open.length && left > 0.5; i++) {
    const some = Math.min(left, CAP * metres - stand.people[open[i]]);
    stand.people[open[i]] += some;
    left -= some;
  }
  crowd.outside += left;
  crowd.total.set(stand.people);

  // A minute of ordinary life, so the first picture already has people on their way somewhere.
  for (let i = 0; i < TRIP_EVERY * TRIPS; i++) stepCrowd(crowd, random);
  crowd.step = 0;
  return crowd;
}

/** How fast people walk into a square, against open ground: 1 when it is empty, almost 0 when it is full. */
function pace(peoplePerM2: number): number {
  if (peoplePerM2 <= 0.5) return 1;
  if (peoplePerM2 <= 1) return 1 - (peoplePerM2 - 0.5) * 0.5;
  if (peoplePerM2 <= 2) return 0.75 - (peoplePerM2 - 1) * 0.31;
  if (peoplePerM2 <= 4) return 0.44 - (peoplePerM2 - 2) * 0.125;
  return Math.max(0.05, 0.19 - (peoplePerM2 - 4) * 0.09);
}

const gain = new Float64Array(8);
const tight = new Float64Array(8);

/** One step for the people of one layer: each square's walkers go to the neighbours they like better. */
function move(crowd: Crowd, layer: Layer, backwards: boolean) {
  const { open, near, total } = crowd;
  const metres = squareMetres(crowd);
  const full = CAP * metres;
  const whole = crowd.ground.cell;
  const { people, far, pull, dislike, ease } = layer;
  const before = crowd.scratch;
  before.set(people);
  const n = open.length;
  for (let i = 0; i < n; i++) {
    const a = open[backwards ? n - 1 - i : i];
    const have = before[a];
    if (have < 0.01) continue;
    const overA = Math.max(0, total[a] / metres - ease);
    const likeA = -pull * far[a] - dislike * overA * overA;
    let all = 0;
    let top = 0;
    let slowest = 1;
    for (let j = 0; j < 8; j++) {
      gain[j] = 0;
      const b = near[a * 8 + j];
      if (b < 0 || total[b] >= full) continue;
      const density = total[b] / metres;
      const overB = Math.max(0, density - ease);
      const better = -pull * far[b] - dislike * overB * overB - likeA;
      if (better <= 1e-6) continue;
      gain[j] = better;
      tight[j] = overB;
      all += better;
      if (better > top) {
        top = better;
        slowest = pace(density);
      }
    }
    if (all === 0) continue;
    // How many set off: fewer when the way ahead is thick, fewer when there is little to gain.
    const out = have * MOVE * slowest * Math.min(1, top / whole);
    for (let j = 0; j < 8; j++) {
      const better = gain[j];
      if (better === 0) continue;
      const b = near[a * 8 + j];
      let some = (out * better) / all;
      some = Math.min(some, full - total[b]);
      // No more than would make the two squares equally good, or they would swing back and forth.
      const slope = 2 * dislike * (overA + tight[j]);
      if (slope > 0) some = Math.min(some, (0.5 * better * metres) / slope);
      if (some <= 0) continue;
      people[a] -= some;
      people[b] += some;
      total[a] -= some;
      total[b] += some;
    }
  }
}

/** The people still outside come in through the entrances, in waves like buses and trains bring them. */
function arrive(crowd: Crowd) {
  let waiting = 0;
  for (const layer of crowd.layers) waiting += layer.arriving;
  if (waiting < 0.5 || crowd.entrances.length === 0) return;
  const wave = 0.5 + 0.5 * Math.sin((2 * Math.PI * crowd.step) / WAVE_STEPS);
  const coming = Math.min(waiting, crowd.outside, ENTER_RATE * (0.2 + 0.8 * wave * wave));
  const full = CAP * squareMetres(crowd);
  for (const layer of crowd.layers) {
    if (layer.arriving <= 0) continue;
    const each = (coming * (layer.arriving / waiting)) / crowd.entrances.length;
    for (const square of crowd.entrances) {
      const some = Math.min(each, full - crowd.total[square], layer.arriving);
      if (some <= 0) continue;
      layer.people[square] += some;
      crowd.total[square] += some;
      crowd.outside -= some;
      layer.arriving -= some;
    }
  }
}

/** A new trip: the oldest one ends where its people are, and a share of those standing set off somewhere. */
function newTrip(crowd: Crowd, random: Random) {
  const stand = crowd.layers[0];
  const trips = crowd.layers.filter((l) => l.kind === "trip");
  const trip = trips[Math.floor(crowd.step / TRIP_EVERY) % trips.length];
  turn(trip, stand, 1);

  let pick = random();
  const kind = TRIP_KINDS.find((k) => (pick -= k.chance) < 0) ?? TRIP_KINDS[0];
  let places = crowd.site.places.map((place, p) => ({ place, p })).filter(({ place, p }) => place.type === kind.what && crowd.squares[p].length > 0);
  if (kind.what === "arena") {
    // One stage's field, not all of them: a set that is on draws more than an empty stage.
    const stages = crowd.layers.filter((l) => l.kind === "stage");
    if (stages.length === 0) return;
    const on = stages.filter((l) => crowd.playing[l.id]);
    const stage = on.length > 0 && random() < 0.7 ? on[Math.floor(random() * on.length)] : stages[Math.floor(random() * stages.length)];
    const zones = new Set(stageZones(crowd.site, stage.id).map((z) => z.place.id));
    places = places.filter(({ place }) => zones.has(place.id));
  }
  if (places.length === 0) return;
  trip.goals = places.flatMap(({ p }) => crowd.squares[p]);
  trip.far = farFrom(crowd, trip.goals);
  // Those already there, or with no way there, stay.
  const lost = trip.far.reduce((most, metres) => Math.max(most, metres), 0);
  turn(stand, trip, kind.share * (0.6 + 0.8 * random()), (square) => trip.far[square] > 0 && trip.far[square] < lost);
}

/** Now and then a standing person wanders a few steps, if there is room. */
function shuffle(crowd: Crowd, random: Random) {
  const stand = crowd.layers[0];
  const loose = stand.ease * squareMetres(crowd);
  let seed = Math.floor(random() * 0x7fffffff) | 1;
  for (let i = 0; i < crowd.open.length; i++) {
    const a = crowd.open[i];
    const have = stand.people[a];
    if (have < 1) continue;
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    const b = crowd.near[a * 8 + ((seed >> 8) & 7)];
    if (b < 0 || crowd.total[b] >= loose) continue;
    const some = Math.min(have * 0.02, loose - crowd.total[b]);
    stand.people[a] -= some;
    stand.people[b] += some;
    crowd.total[a] -= some;
    crowd.total[b] += some;
  }
}

export function stepCrowd(crowd: Crowd, random: Random) {
  crowd.step += 1;
  const stand = crowd.layers[0];

  if (crowd.step % TRIP_EVERY === 0) newTrip(crowd, random);
  // A surge lets go after a while: its people stay where they are and stand.
  crowd.layers = crowd.layers.filter((layer) => {
    if (layer.kind !== "surge" || crowd.step < layer.until) return true;
    turn(layer, stand, 1);
    return false; // those still outside for it stay outside
  });

  arrive(crowd);
  const backwards = crowd.step % 2 === 0;
  crowd.layers.forEach((layer, i) => {
    if (!layer.people.some((n) => n > 0.01)) return;
    // The crowd has changed since they last looked: a jam on the way is now a reason to go round.
    if (layer.pull > 0 && (crowd.step + i) % LOOK_EVERY === 0) layer.far = farFrom(crowd, layer.goals);
    move(crowd, layer, backwards);
  });
  shuffle(crowd, random);

  // Those who reached an entrance on their way home go out.
  const leave = crowd.layers.find((l) => l.kind === "leave")!;
  for (const square of crowd.entrances) {
    const some = leave.people[square] * EXIT_SHARE;
    leave.people[square] -= some;
    crowd.total[square] -= some;
    crowd.outside += some;
  }
  remember(crowd);
}

/** People outside whom no layer is waiting for. */
function free(crowd: Crowd): number {
  let promised = 0;
  for (const layer of crowd.layers) promised += layer.arriving;
  return Math.max(0, crowd.outside - promised);
}

/**
 * A set starts on a stage: the stage's next set in the schedule (they come
 * round in order). Its expected crowd makes for the stage: people already on
 * the site first, and more come in through the entrances if they are needed.
 */
export function setStarts(crowd: Crowd, stageId: string, random: Random): SetRow {
  void random;
  const stage = crowd.site.places.find((p) => p.id === stageId);
  if (!stage || stage.type !== "stage") throw new Refusal(400, `"${stageId}" is not a stage on this site.`);
  const layer = layerOf(crowd, "stage", stageId);
  if (!layer) throw new Refusal(400, `The stage "${stageId}" has no arena the public can walk to.`);
  const sets = crowd.schedule.filter((row) => row.stage === stageId);
  if (sets.length === 0) throw new Refusal(400, `The schedule has no set on "${stageId}".`);

  const index = crowd.next_set[stageId] ?? 0;
  const row = sets[index % sets.length];
  crowd.next_set[stageId] = index + 1;
  crowd.playing[stageId] = row;

  const stand = crowd.layers[0];
  const idle = crowd.layers.filter((l) => l.kind === "stand" || l.kind === "trip");
  const here = sum(layer.people);
  let need = row.expected_crowd - here - layer.arriving;
  if (need < 0) {
    // A smaller set than the last: fewer are on their way, and some of those here lose interest.
    const fewer = Math.min(layer.arriving, -need);
    layer.arriving -= fewer;
    need += fewer;
    if (need < 0 && here > 0) turn(layer, stand, -need / here);
    return row;
  }
  const pool = idle.reduce((n, l) => n + sum(l.people), 0);
  const take = Math.min(need, Math.max(0, pool - crowd.capacity * KEEP_IDLE));
  if (take > 0) for (const from of idle) turn(from, layer, take / pool);
  layer.arriving += Math.min(need - take, free(crowd));
  return row;
}

/**
 * The set on a stage ends: its crowd goes for food, water or another stage,
 * and part of it goes home through the entrances: a small part after an early
 * set, half after the stage's last set of the night.
 */
export function setEnds(crowd: Crowd, stageId: string, random: Random) {
  const stage = crowd.site.places.find((p) => p.id === stageId);
  if (!stage || stage.type !== "stage") throw new Refusal(400, `"${stageId}" is not a stage on this site.`);
  delete crowd.playing[stageId];
  const layer = layerOf(crowd, "stage", stageId);
  if (!layer) return;
  layer.arriving = 0;

  const sets = crowd.schedule.filter((row) => row.stage === stageId).length;
  const last = sets > 0 && (crowd.next_set[stageId] ?? 0) % sets === 0;
  const home = (last ? LEAVE_AFTER_LAST : LEAVE_AFTER_SET) * (0.9 + 0.2 * random());
  if (crowd.entrances.length > 0) turn(layer, crowd.layers.find((l) => l.kind === "leave")!, home);

  // The rest set off with the trips that are under way, except one that leads back to this field.
  const zones = stageZones(crowd.site, stageId).flatMap((z) => crowd.squares[crowd.site.places.indexOf(z.place)]);
  const away = crowd.layers.filter((l) => l.kind === "trip" && sum(l.people) > 0 && !zones.some((square) => l.far[square] === 0));
  away.forEach((trip, i) => turn(layer, trip, 0.8 / (away.length - i)));
  turn(layer, crowd.layers[0], 1);
}

/** Packs one place: the people around it press in, and hold for two and a half minutes. */
export function surge(crowd: Crowd, placeId: string, random: Random) {
  void random;
  const p = crowd.site.places.findIndex((place) => place.id === placeId);
  if (p < 0) throw new Refusal(400, `"${placeId}" is not a place on this site.`);
  const squares = crowd.squares[p];
  if (squares.length === 0) throw new Refusal(400, `The public cannot walk to "${placeId}".`);

  let layer = layerOf(crowd, "surge", placeId);
  if (!layer) {
    layer = newLayer(crowd, "surge", placeId, squares);
    crowd.layers.push(layer);
  }
  layer.until = crowd.step + SURGE_HOLD_STEPS;

  // The nearest people first, whatever they were doing, until there are enough to pack the place.
  let need = SURGE_DENSITY * squares.length * squareMetres(crowd) - sum(layer.people);
  const far = layer.far;
  const others = crowd.layers.filter((l) => l.kind !== "surge");
  const nearestFirst = [...crowd.open].sort((a, b) => far[a] - far[b]);
  for (const square of nearestFirst) {
    if (need <= 0) break;
    for (const from of others) {
      const some = Math.min(need, from.people[square]);
      from.people[square] -= some;
      layer.people[square] += some;
      need -= some;
    }
  }
  // A place too large for the people on the site: more come in for it.
  if (need > 0) layer.arriving += Math.min(need, free(crowd));
}

/** People per square metre on every square of the ground, as the route search wants them. */
export function crowdDensity(crowd: Crowd): Float32Array {
  const metres = squareMetres(crowd);
  const out = new Float32Array(crowd.total.length);
  for (let i = 0; i < crowd.open.length; i++) out[crowd.open[i]] = crowd.total[crowd.open[i]] / metres;
  return out;
}

/** How many people are on the site. */
export function onSite(crowd: Crowd): number {
  return sum(crowd.total);
}

/** How many people stand in a place. */
export function peopleIn(crowd: Crowd, placeId: string): number {
  const p = crowd.site.places.findIndex((place) => place.id === placeId);
  return p < 0 ? 0 : crowd.squares[p].reduce((n, square) => n + crowd.total[square], 0);
}

/** The crowd for the screens: the people on each square, packed into a short text. */
export function crowdState(crowd: Crowd): CrowdState {
  const { cell, cols, rows } = crowd.ground;
  return { cell, cols, rows, people: packPeople(crowd.total), total: Math.round(onSite(crowd)) };
}

/** The level of every place, steadied over the last few steps. */
export function crowdLevels(crowd: Crowd): { [placeId: string]: Level } {
  const levels: { [placeId: string]: Level } = {};
  crowd.site.places.forEach((place, p) => {
    let all = 0;
    for (const step of crowd.recent) all += step[p];
    levels[place.id] = levelOf(crowd.recent.length > 0 ? all / crowd.recent.length : 0);
  });
  return levels;
}

/** A spot inside a place where someone of the crowd stands, or null if nobody is there. */
export function dotIn(crowd: Crowd, place: Place, random: Random): Point | null {
  const p = crowd.site.places.indexOf(place);
  const squares = p >= 0 ? crowd.squares[p] : [];
  let people = 0;
  for (const square of squares) people += crowd.total[square];
  if (people < 1) return null;
  let pick = random() * people;
  const square = squares.find((s) => (pick -= crowd.total[s]) < 0) ?? squares[squares.length - 1];
  const { cell, cols } = crowd.ground;
  const inside = (n: number, low: number, high: number) => Math.min(Math.max(n, Math.min(low + 1, high)), Math.max(high - 1, low));
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    x: round(inside(((square % cols) + random()) * cell, place.x, place.x + place.width)),
    y: round(inside((Math.floor(square / cols) + random()) * cell, place.y, place.y + place.height)),
  };
}
